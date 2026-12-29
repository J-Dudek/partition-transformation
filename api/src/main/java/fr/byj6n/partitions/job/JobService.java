package fr.byj6n.partitions.job;

import fr.byj6n.partitions.common.AfterCommit;
import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.instrument.Instrument;
import fr.byj6n.partitions.instrument.InstrumentCatalogue;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.MemberService;
import fr.byj6n.partitions.member.Role;
import fr.byj6n.partitions.security.SecretToken;
import fr.byj6n.partitions.storage.Download;
import fr.byj6n.partitions.storage.FileKind;
import fr.byj6n.partitions.storage.FileStorage;
import fr.byj6n.partitions.storage.PartHeader;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
@Transactional(readOnly = true)
public class JobService {

    static final String NOT_FOUND = "Ce dépôt n'existe pas.";
    static final String EMPTY_FILE = "Le fichier déposé est vide.";
    static final String UNKNOWN_INSTRUMENT = "Instrument inconnu : %s.";
    static final String TRANSPOSITION_NEEDS_SOURCE = "Indiquez l'instrument de la partie déposée pour la transposer.";
    static final String NOT_TRANSPOSABLE = "%s : partie impossible à transposer.";
    public static final String NOT_READY = "Le traitement de cette partition n'est pas terminé.";
    static final String ORIGINAL_NOT_FOUND = "Cette page de l'original n'existe pas.";
    static final String IN_PROGRESS =
            "Cette partition est en cours de traitement : elle pourra être supprimée une fois terminée.";
    static final String PUBLISHED =
            "Cette partie est publiée au catalogue : un administrateur doit d'abord l'en retirer.";
    public static final String FILE_IN_PROGRESS =
            "Une partie de ce fichier est en cours de traitement : réessayez une fois le traitement terminé.";
    static final String FILE_PUBLISHED = "Une partie de ce fichier est publiée au catalogue : supprimez les autres"
            + " une à une, ou demandez à un administrateur de la retirer.";
    static final String NOT_ENGRAVABLE = "Seule une partition prête peut être regravée.";
    static final String NOT_CORRECTABLE = "Seule une partition prête peut être corrigée.";
    static final String NOT_MUSICXML =
            "Envoyez la partition exportée de MuseScore au format MusicXML (.musicxml, .xml ou .mxl).";
    static final String PUBLIC_NOT_FOUND = "Ce lien d'essai a expiré ou n'existe pas.";
    static final String SATURATED = "Trop d'essais en cours : réessayez dans quelques minutes.";

    private static final Logger log = LoggerFactory.getLogger(JobService.class);

    private static final int RECENT_JOBS = 50;
    private static final int MAX_FILENAME_LENGTH = 255;

    private final ProcessingJobRepository jobs;
    private final Publications publications;
    private final MemberService members;
    private final WorkerJson worker;
    private final EngravingRules engravingRules;
    private final InstrumentCatalogue instruments;
    private final FileStorage storage;
    private final AppProperties.PublicJobs trials;
    private final Clock clock;

    JobService(
            ProcessingJobRepository jobs,
            Publications publications,
            MemberService members,
            WorkerJson worker,
            EngravingRules engravingRules,
            InstrumentCatalogue instruments,
            FileStorage storage,
            AppProperties properties,
            Clock clock) {
        this.jobs = jobs;
        this.publications = publications;
        this.members = members;
        this.worker = worker;
        this.engravingRules = engravingRules;
        this.instruments = instruments;
        this.storage = storage;
        this.trials = properties.publicJobs();
        this.clock = clock;
    }

    /** Range le fichier sur le volume puis met le traitement en file (le worker est notifié). */
    @Transactional
    public JobDto submit(MemberIdentity actor, MultipartFile file, SubmitJobForm form) {
        ProcessingJob job = accept(
                file,
                form,
                (id, source, filename, request) -> ProcessingJob.submitted(
                        id,
                        source,
                        filename,
                        request,
                        actor.id(),
                        Boolean.TRUE.equals(form.notifyByEmail()),
                        clock.instant()));
        return toDto(job, Map.of(), List.of(job), Map.of(actor.id(), actor.displayName()));
    }

    /**
     * Essai sans compte : même traitement, retrouvé par un jeton secret au lieu d'une session.
     * Refusé quand trop d'essais attendent déjà, pour ne pas retarder les membres.
     */
    @Transactional
    public PublicJobCreated submitTrial(MultipartFile file, SubmitJobForm form) {
        if (jobs.countWaitingTrials() >= trials.maxWaiting()) {
            throw ApiException.unavailable(SATURATED);
        }
        SecretToken token = SecretToken.generate();
        accept(
                file,
                form,
                (id, source, filename, request) ->
                        ProcessingJob.trial(id, source, filename, request, token.hash(), clock.instant()));
        return new PublicJobCreated(token.value());
    }

    /** Partie d'un essai vue par son visiteur, jusqu'à son expiration. */
    public PublicJobDto trial(String token, int part) {
        ProcessingJob job = findTrial(token, part);
        List<PublicJobDto.FilePart> fileParts = fileParts(job).stream()
                .map(sibling -> new PublicJobDto.FilePart(sibling.getPartNumber(), label(sibling)))
                .toList();
        return new PublicJobDto(
                job.getStatus(),
                job.isReengraving(),
                job.getKind(),
                job.getOriginalFilename(),
                job.getRequest(),
                readResult(job),
                job.getErrorMessage(),
                job.getCreatedAt(),
                job.getFinishedAt(),
                expiry(job),
                job.getPartNumber(),
                fileParts);
    }

    /** Fichier produit pour une partie d'un essai. */
    public Download trialDownload(String token, int part, FileKind kind) {
        return download(findTrial(token, part), kind);
    }

    /** Page de l'original d'une partie d'un essai. */
    public Download trialOriginal(String token, int part, int page) {
        return original(findTrial(token, part), page);
    }

    /** Efface les essais traités depuis plus longtemps que leur durée de conservation, avec leurs fichiers. */
    @Transactional
    public int purgeExpiredTrials() {
        List<ProcessingJob> expired =
                jobs.findBySubmittedByIsNullAndFinishedAtBefore(clock.instant().minus(trials.retention()));
        int purged = (int) expired.stream().filter(this::remove).count();
        if (purged > 0) {
            log.info("{} essai(s) sans compte expiré(s) effacé(s)", purged);
        }
        return purged;
    }

    /** Dépôts du plus récent au plus ancien : ceux du membre, ceux de tous les membres pour un administrateur. */
    public List<JobDto> recent(MemberIdentity actor) {
        Limit limit = Limit.of(RECENT_JOBS);
        List<ProcessingJob> recent = actor.role() == Role.ADMIN
                ? jobs.findBySubmittedByIsNotNullOrderByCreatedAtDescPartNumberAsc(limit)
                : jobs.findBySubmittedByOrderByCreatedAtDescPartNumberAsc(actor.id(), limit);
        Map<String, List<ProcessingJob>> files = partsByFile(recent);
        Map<UUID, UUID> published = publications.partIdsByJob(
                ids(files.values().stream().flatMap(List::stream).toList()));
        Map<UUID, String> submitters = members.displayNames(submitters(recent));
        return recent.stream()
                .map(job -> toDto(job, published, files.getOrDefault(job.getSourcePath(), List.of(job)), submitters))
                .toList();
    }

    public JobDto get(MemberIdentity actor, UUID id) {
        ProcessingJob job = findVisible(actor, id);
        List<ProcessingJob> file = fileParts(job);
        return toDto(job, publications.partIdsByJob(ids(file)), file, members.displayNames(submitters(List.of(job))));
    }

    /** Parties tirées du même fichier qu'un traitement visible par ce membre, celui-ci compris, dans leur ordre. */
    public List<ProcessingJob> fileOf(MemberIdentity actor, UUID id) {
        return fileParts(findVisible(actor, id));
    }

    /**
     * Traitement de ce membre (ou de n'importe quel membre pour un administrateur), sinon introuvable :
     * les essais sans compte n'appartiennent à personne.
     */
    public ProcessingJob findVisible(MemberIdentity actor, UUID id) {
        return jobs.findById(id)
                .filter(job -> job.isVisibleTo(actor))
                .orElseThrow(() -> ApiException.notFound(NOT_FOUND));
    }

    /** Résultat d'un traitement réussi ; refusé tant qu'il n'est pas terminé. */
    public JobResult result(ProcessingJob job) {
        if (job.getStatus() != JobStatus.SUCCEEDED) {
            throw ApiException.conflict(NOT_READY);
        }
        return lastResult(job);
    }

    /**
     * Dernier résultat d'un traitement qui a réussi, y compris pendant sa regravure ou sa correction :
     * celui des fichiers servis à cet instant.
     */
    public JobResult lastResult(ProcessingJob job) {
        JobResult result = readResult(job);
        if (result == null) {
            throw ApiException.conflict(NOT_READY);
        }
        return result;
    }

    /**
     * Supprime un dépôt et ses fichiers. Refusé pendant le traitement, et tant que sa partie est au
     * catalogue : elle y est servie à partir de ces fichiers.
     */
    @Transactional
    public void delete(MemberIdentity actor, UUID id) {
        ProcessingJob job = findVisible(actor, id);
        if (!publications.partIdsByJob(List.of(id)).isEmpty()) {
            throw ApiException.conflict(PUBLISHED);
        }
        if (!remove(job)) {
            throw ApiException.conflict(IN_PROGRESS);
        }
    }

    /**
     * Supprime toutes les parties tirées du même fichier, et le fichier : tout ou rien, refusé si l'une
     * d'elles est au catalogue ou en cours de traitement.
     */
    @Transactional
    public void deleteFile(MemberIdentity actor, UUID id) {
        List<ProcessingJob> file = fileOf(actor, id);
        if (!publications.partIdsByJob(ids(file)).isEmpty()) {
            throw ApiException.conflict(FILE_PUBLISHED);
        }
        for (ProcessingJob part : file) {
            if (!remove(part)) {
                throw ApiException.conflict(FILE_IN_PROGRESS); // annule les suppressions déjà faites
            }
        }
    }

    /**
     * Regrave la partie avec les réglages du musicien, sans nouvelle reconnaissance : refusé tant que
     * la partition n'est pas prête. Le catalogue sert les fichiers d'une partie publiée, il suit donc.
     */
    @Transactional
    public JobDto engrave(MemberIdentity actor, UUID id, EngravingRequest request) {
        findVisible(actor, id);
        requestEngraving(id, request);
        return get(actor, id);
    }

    /**
     * Corrige l'en-tête de la partie (titre, auteurs, instrument, pupitre) et la regrave avec les
     * derniers réglages demandés ; publiée, elle suit cet en-tête au catalogue, au besoin dans un autre
     * morceau. Refusé tant que la partition n'est pas prête. Le nouvel en-tête reste acquis même si
     * la regravure échoue : seuls les PDF gardent alors l'ancien, jusqu'à la prochaine.
     */
    @Transactional
    public JobDto correctHeader(MemberIdentity actor, UUID id, HeaderRequest request) {
        ProcessingJob job = findVisible(actor, id);
        Instrument instrument = known(request.instrument());
        JobResult.Metadata header = result(job)
                .metadata()
                .corrected(
                        request.title().strip(),
                        Texts.clean(request.composer()),
                        Texts.clean(request.arranger()),
                        instrument,
                        request.pupitre());
        if (jobs.requestRevision(id, JobKind.ENGRAVE.name(), null, worker.write(header)) == 0) {
            throw ApiException.conflict(NOT_ENGRAVABLE);
        }
        publications.headerCorrected(id, header, actor.id());
        return get(actor, id);
    }

    /**
     * Remplace la lecture d'Audiveris par le MusicXML corrigé du musicien : le worker le contrôle et le
     * grave, sans nouvelle reconnaissance. Refusé tant que la partition n'est pas prête ; une partie
     * publiée se corrige aussi, le catalogue servant ses fichiers. Le fichier n'est rangé que si la
     * demande est acceptée, et la notification du worker attend la fin de la transaction.
     */
    @Transactional
    public JobDto correct(MemberIdentity actor, UUID id, MultipartFile file) {
        ProcessingJob job = findVisible(actor, id);
        if (file.isEmpty() || !isMusicXml(file.getOriginalFilename())) {
            throw ApiException.badRequest(NOT_MUSICXML);
        }
        if (jobs.requestRevision(id, JobKind.CORRECT.name(), null, null) == 0) {
            throw ApiException.conflict(NOT_CORRECTABLE);
        }
        try (InputStream content = file.getInputStream()) {
            storage.write(job.correctionPath(), content);
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
        return get(actor, id);
    }

    private static boolean isMusicXml(@Nullable String filename) {
        String name = filename == null ? "" : filename.toLowerCase(Locale.ROOT);
        return name.endsWith(".musicxml") || name.endsWith(".xml") || name.endsWith(".mxl");
    }

    /** Regrave une partie d'un essai sans compte ; il expire toujours 24 h après son traitement. */
    @Transactional
    public PublicJobDto engraveTrial(String token, int part, EngravingRequest request) {
        requestEngraving(findTrial(token, part).getId(), request);
        return trial(token, part);
    }

    /** Fichier produit, pour l'aperçu avant publication. */
    public Download download(MemberIdentity actor, UUID id, FileKind kind) {
        return download(findVisible(actor, id), kind);
    }

    /** PDF de chaque partie prête du fichier, dans les deux sens, en une archive ZIP. */
    public Download archive(MemberIdentity actor, UUID id) {
        return archive(fileOf(actor, id));
    }

    /** Archive des PDF de toutes les parties du fichier d'un essai, ouverte depuis l'une d'elles. */
    public Download trialArchive(String token, int part) {
        return archive(fileParts(findTrial(token, part)));
    }

    private Download archive(List<ProcessingJob> file) {
        List<ProcessingJob> ready = file.stream()
                .filter(part -> part.getStatus() == JobStatus.SUCCEEDED)
                .toList();
        if (ready.isEmpty()) {
            throw ApiException.conflict(NOT_READY);
        }
        List<Download> pdfs = ready.stream()
                .flatMap(part ->
                        Stream.of(FileKind.PORTRAIT_PDF, FileKind.LANDSCAPE_PDF).map(kind -> download(part, kind)))
                .toList();
        return Download.archive(pdfs, result(ready.getFirst()).metadata().title());
    }

    private Download download(ProcessingJob job, FileKind kind) {
        PartHeader header = result(job).metadata().header();
        return Download.of(storage.read(job.outputPath(kind)), kind, header);
    }

    /** Page de l'original d'où vient la partie, à comparer avec la gravure avant publication. */
    public Download original(MemberIdentity actor, UUID id, int page) {
        return original(findVisible(actor, id), page);
    }

    private Download original(ProcessingJob job, int page) {
        JobResult result = result(job);
        if (page < 1 || page > result.originalPages()) {
            throw ApiException.notFound(ORIGINAL_NOT_FOUND);
        }
        return Download.originalPage(
                storage.read(job.originalPath(page)), page, result.metadata().header());
    }

    /** Vérifie les réglages puis remet la partie en file : le worker est notifié. */
    private void requestEngraving(UUID id, EngravingRequest request) {
        engravingRules.check(request.portrait());
        engravingRules.check(request.landscape());
        if (jobs.requestRevision(id, JobKind.ENGRAVE.name(), worker.write(request), null) == 0) {
            throw ApiException.conflict(NOT_ENGRAVABLE);
        }
    }

    /**
     * Partie d'un essai encore disponible : passé sa durée de conservation, il est introuvable même
     * avant la purge. Le jeton désigne la première partie du fichier déposé, et ouvre les suivantes.
     */
    private ProcessingJob findTrial(String token, int part) {
        return jobs.findByPublicTokenHash(SecretToken.hash(token))
                .filter(job -> {
                    Instant expiry = expiry(job);
                    return expiry == null || clock.instant().isBefore(expiry);
                })
                .flatMap(first -> part == first.getPartNumber()
                        ? Optional.of(first)
                        : jobs.findBySourcePathAndPartNumber(first.getSourcePath(), part))
                .orElseThrow(() -> ApiException.notFound(PUBLIC_NOT_FOUND));
    }

    private @Nullable Instant expiry(ProcessingJob job) {
        Instant finished = job.getFinishedAt();
        return job.isTrial() && finished != null ? finished.plus(trials.retention()) : null;
    }

    /** Valide la saisie, range le fichier sur le volume et enregistre le traitement créé par {@code factory}. */
    private ProcessingJob accept(MultipartFile file, SubmitJobForm form, JobFactory factory) {
        if (file.isEmpty()) {
            throw ApiException.badRequest(EMPTY_FILE);
        }
        JobRequest request = validated(form);
        UUID id = UUID.randomUUID();
        String folder = ProcessingJob.uploadFolder(id);
        String sourcePath = folder + "/depot";
        try (InputStream content = file.getInputStream()) {
            storage.write(sourcePath, content);
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
        try {
            return jobs.saveAndFlush(factory.create(id, sourcePath, filename(file), request));
        } catch (RuntimeException exception) {
            storage.deleteFolder(folder);
            throw exception;
        }
    }

    @FunctionalInterface
    private interface JobFactory {
        ProcessingJob create(UUID id, String sourcePath, @Nullable String filename, JobRequest request);
    }

    /**
     * Supprime le traitement sauf s'il est en cours, puis ses dossiers une fois la transaction validée :
     * ses résultats, et le fichier déposé avec la dernière partie qui en est tirée.
     *
     * @return faux si le worker le traite
     */
    private boolean remove(ProcessingJob job) {
        jobs.lockFile(job.getSourcePath());
        if (jobs.deleteUnlessRunning(job.getId()) == 0) {
            return false;
        }
        List<String> folders = jobs.existsBySourcePath(job.getSourcePath())
                ? List.of(job.resultFolder())
                : List.of(job.resultFolder(), job.sourceFolder());
        AfterCommit.run(() -> deleteFolders(folders));
        return true;
    }

    /** Fichiers d'un dépôt supprimé : en cas d'échec, ils restent sur le volume sans plus servir. */
    private void deleteFolders(List<String> folders) {
        for (String folder : folders) {
            try {
                storage.deleteFolder(folder);
            } catch (UncheckedIOException exception) {
                log.warn("dossier {} d'un dépôt supprimé resté sur le volume", folder, exception);
            }
        }
    }

    private @Nullable JobResult readResult(ProcessingJob job) {
        String result = job.getResult();
        return result == null ? null : worker.read(result, JobResult.class);
    }

    /** Parties tirées du même fichier que ce traitement, celui-ci compris, dans leur ordre. */
    private List<ProcessingJob> fileParts(ProcessingJob job) {
        return partsByFile(List.of(job)).getOrDefault(job.getSourcePath(), List.of(job));
    }

    /** Parties tirées des fichiers de ces traitements, dans leur ordre, par fichier déposé. */
    private Map<String, List<ProcessingJob>> partsByFile(Collection<ProcessingJob> listed) {
        List<String> files =
                listed.stream().map(ProcessingJob::getSourcePath).distinct().toList();
        return jobs.findBySourcePathInOrderByPartNumberAsc(files).stream()
                .collect(Collectors.groupingBy(ProcessingJob::getSourcePath));
    }

    /** Libellé de la partie, une fois reconnue. */
    private @Nullable String label(ProcessingJob job) {
        JobResult result = readResult(job);
        return result == null ? null : result.metadata().partLabel();
    }

    private static List<UUID> ids(Collection<ProcessingJob> listed) {
        return listed.stream().map(ProcessingJob::getId).toList();
    }

    /**
     * @param published partie du catalogue de chaque traitement publié
     * @param submitters nom affiché des membres, par identifiant, dont l'auteur de ce dépôt
     */
    private JobDto toDto(
            ProcessingJob job, Map<UUID, UUID> published, List<ProcessingJob> fileParts, Map<UUID, String> submitters) {
        return new JobDto(
                job.getId(),
                job.getStatus(),
                job.isReengraving(),
                job.getKind(),
                job.isNotifyByEmail(),
                job.getOriginalFilename(),
                job.getRequest(),
                readResult(job),
                job.getErrorMessage(),
                job.getCreatedAt(),
                job.getFinishedAt(),
                published.get(job.getId()),
                job.getPartNumber(),
                fileParts.stream().map(part -> filePart(part, published)).toList(),
                submitterName(job, submitters));
    }

    /** Membres qui ont déposé ces traitements (les essais sans compte n'en ont pas). */
    private static Set<UUID> submitters(List<ProcessingJob> jobs) {
        return jobs.stream()
                .map(ProcessingJob::getSubmittedBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
    }

    private static @Nullable String submitterName(ProcessingJob job, Map<UUID, String> submitters) {
        UUID submitter = job.getSubmittedBy();
        return submitter == null ? null : submitters.get(submitter);
    }

    private JobDto.FilePart filePart(ProcessingJob part, Map<UUID, UUID> published) {
        JobResult result = readResult(part);
        return new JobDto.FilePart(
                part.getId(),
                part.getPartNumber(),
                result == null ? null : result.metadata().partLabel(),
                part.getStatus(),
                published.containsKey(part.getId()),
                result != null && result.needsReview());
    }

    /**
     * Refuse tout de suite une transposition impossible, plutôt qu'après plusieurs minutes de
     * reconnaissance. Le worker applique les mêmes règles.
     */
    private JobRequest validated(SubmitJobForm form) {
        Instrument instrument = known(form.instrument());
        Instrument target = known(form.targetInstrument());
        if (target != null) {
            if (instrument == null) {
                throw ApiException.badRequest(TRANSPOSITION_NEEDS_SOURCE);
            }
            transposable(instrument);
            transposable(target);
        }
        return new JobRequest(
                Texts.clean(form.title()),
                Texts.clean(form.composer()),
                Texts.clean(form.arranger()),
                key(instrument),
                form.pupitre(),
                key(target),
                Objects.requireNonNullElse(form.octaveShift(), 0));
    }

    /** Instrument saisi, ou rien s'il ne l'est pas ; refusé s'il n'est pas au catalogue. */
    private @Nullable Instrument known(@Nullable String key) {
        String cleaned = Texts.clean(key);
        if (cleaned == null) {
            return null;
        }
        return instruments
                .find(cleaned)
                .orElseThrow(() -> ApiException.badRequest(UNKNOWN_INSTRUMENT.formatted(cleaned)));
    }

    private static @Nullable String key(@Nullable Instrument instrument) {
        return instrument == null ? null : instrument.key();
    }

    private static void transposable(Instrument instrument) {
        if (!instrument.transposable()) {
            throw ApiException.badRequest(NOT_TRANSPOSABLE.formatted(instrument.name()));
        }
    }

    private static @Nullable String filename(MultipartFile file) {
        String name = Texts.clean(file.getOriginalFilename());
        return name == null || name.length() <= MAX_FILENAME_LENGTH ? name : name.substring(0, MAX_FILENAME_LENGTH);
    }
}
