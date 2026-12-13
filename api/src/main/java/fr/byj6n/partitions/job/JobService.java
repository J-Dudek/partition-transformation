package fr.byj6n.partitions.job;

import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.instrument.Instrument;
import fr.byj6n.partitions.instrument.InstrumentCatalogue;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.Role;
import fr.byj6n.partitions.security.SecretToken;
import fr.byj6n.partitions.storage.Download;
import fr.byj6n.partitions.storage.FileKind;
import fr.byj6n.partitions.storage.FileStorage;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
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
    static final String IN_PROGRESS =
            "Cette partition est en cours de traitement : elle pourra être supprimée une fois terminée.";
    static final String PUBLISHED =
            "Cette partie est publiée au catalogue : un administrateur doit d'abord l'en retirer.";
    static final String NOT_ENGRAVABLE = "Seule une partition prête peut être regravée.";
    static final String PUBLIC_NOT_FOUND = "Ce lien d'essai a expiré ou n'existe pas.";
    static final String SATURATED = "Trop d'essais en cours : réessayez dans quelques minutes.";

    private static final Logger log = LoggerFactory.getLogger(JobService.class);

    private static final int RECENT_JOBS = 50;
    private static final int MAX_FILENAME_LENGTH = 255;

    private final ProcessingJobRepository jobs;
    private final Publications publications;
    private final WorkerJson worker;
    private final EngravingRules engravingRules;
    private final InstrumentCatalogue instruments;
    private final FileStorage storage;
    private final AppProperties.PublicJobs trials;
    private final Clock clock;

    JobService(
            ProcessingJobRepository jobs,
            Publications publications,
            WorkerJson worker,
            EngravingRules engravingRules,
            InstrumentCatalogue instruments,
            FileStorage storage,
            AppProperties properties,
            Clock clock) {
        this.jobs = jobs;
        this.publications = publications;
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
                (id, source, filename, request) ->
                        ProcessingJob.submitted(id, source, filename, request, actor.id(), clock.instant()));
        return toDto(job, null);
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

    /** Essai vu par son visiteur, jusqu'à son expiration. */
    public PublicJobDto trial(String token) {
        ProcessingJob job = findTrial(token);
        return new PublicJobDto(
                job.getStatus(),
                job.isReengraving(),
                job.getOriginalFilename(),
                job.getRequest(),
                readResult(job),
                job.getErrorMessage(),
                job.getCreatedAt(),
                job.getFinishedAt(),
                expiry(job));
    }

    /** Fichier produit par un essai. */
    public Download trialDownload(String token, FileKind kind) {
        return download(findTrial(token), kind);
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

    public List<JobDto> recent(MemberIdentity actor) {
        List<ProcessingJob> recent = jobs.findBySubmittedByOrderByCreatedAtDesc(actor.id(), Limit.of(RECENT_JOBS));
        Map<UUID, UUID> parts = publications.partIdsByJob(
                recent.stream().map(ProcessingJob::getId).toList());
        return recent.stream().map(job -> toDto(job, parts.get(job.getId()))).toList();
    }

    public JobDto get(MemberIdentity actor, UUID id) {
        ProcessingJob job = findVisible(actor, id);
        return toDto(job, publications.partIdsByJob(List.of(id)).get(id));
    }

    /**
     * Traitement de ce membre (ou de n'importe quel membre pour un administrateur), sinon introuvable :
     * les essais sans compte n'appartiennent à personne.
     */
    public ProcessingJob findVisible(MemberIdentity actor, UUID id) {
        return jobs.findById(id)
                .filter(job -> !job.isTrial()
                        && (actor.role() == Role.ADMIN || actor.id().equals(job.getSubmittedBy())))
                .orElseThrow(() -> ApiException.notFound(NOT_FOUND));
    }

    /** Résultat d'un traitement réussi ; refusé tant qu'il n'est pas terminé. */
    public JobResult result(ProcessingJob job) {
        String result = job.getResult();
        if (job.getStatus() != JobStatus.SUCCEEDED || result == null) {
            throw ApiException.conflict(NOT_READY);
        }
        return worker.read(result, JobResult.class);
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
     * Regrave la partie avec les réglages du musicien, sans nouvelle reconnaissance : refusé tant que
     * la partition n'est pas prête, et une fois sa partie publiée.
     */
    @Transactional
    public JobDto engrave(MemberIdentity actor, UUID id, EngravingRequest request) {
        findVisible(actor, id);
        if (!publications.partIdsByJob(List.of(id)).isEmpty()) {
            throw ApiException.conflict(PUBLISHED);
        }
        requestEngraving(id, request);
        return get(actor, id);
    }

    /** Regrave un essai sans compte ; il expire toujours 24 h après son traitement. */
    @Transactional
    public PublicJobDto engraveTrial(String token, EngravingRequest request) {
        requestEngraving(findTrial(token).getId(), request);
        return trial(token);
    }

    /** Fichier produit, pour l'aperçu avant publication. */
    public Download download(MemberIdentity actor, UUID id, FileKind kind) {
        return download(findVisible(actor, id), kind);
    }

    private Download download(ProcessingJob job, FileKind kind) {
        JobResult.Metadata metadata = result(job).metadata();
        return Download.of(storage.read(job.outputPath(kind)), kind, metadata.title(), metadata.partLabel());
    }

    /** Vérifie les réglages puis remet la partie en file : le worker est notifié. */
    private void requestEngraving(UUID id, EngravingRequest request) {
        engravingRules.check(request.portrait());
        engravingRules.check(request.landscape());
        if (jobs.requestEngraving(id, worker.write(request)) == 0) {
            throw ApiException.conflict(NOT_ENGRAVABLE);
        }
    }

    /** Essai encore disponible : passé sa durée de conservation, il est introuvable même avant la purge. */
    private ProcessingJob findTrial(String token) {
        return jobs.findByPublicTokenHash(SecretToken.hash(token))
                .filter(job -> {
                    Instant expiry = expiry(job);
                    return expiry == null || clock.instant().isBefore(expiry);
                })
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
     * Supprime le traitement sauf s'il est en cours, puis ses dossiers une fois la transaction validée.
     *
     * @return faux si le worker le traite
     */
    private boolean remove(ProcessingJob job) {
        if (jobs.deleteUnlessRunning(job.getId()) == 0) {
            return false;
        }
        List<String> folders = job.folders();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                deleteFolders(folders);
            }
        });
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

    private JobDto toDto(ProcessingJob job, @Nullable UUID partId) {
        return new JobDto(
                job.getId(),
                job.getStatus(),
                job.isReengraving(),
                job.getOriginalFilename(),
                job.getRequest(),
                readResult(job),
                job.getErrorMessage(),
                job.getCreatedAt(),
                job.getFinishedAt(),
                partId);
    }

    /**
     * Refuse tout de suite une transposition impossible, plutôt qu'après plusieurs minutes de
     * reconnaissance. Le worker applique les mêmes règles.
     */
    private JobRequest validated(SubmitJobForm form) {
        String instrument = known(form.instrument());
        String target = known(form.targetInstrument());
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
                instrument,
                form.pupitre(),
                target,
                Objects.requireNonNullElse(form.octaveShift(), 0));
    }

    private @Nullable String known(@Nullable String key) {
        String cleaned = Texts.clean(key);
        if (cleaned != null && instruments.find(cleaned).isEmpty()) {
            throw ApiException.badRequest(UNKNOWN_INSTRUMENT.formatted(cleaned));
        }
        return cleaned;
    }

    private void transposable(String key) {
        Instrument instrument = instruments.find(key).orElseThrow();
        if (!instrument.transposable()) {
            throw ApiException.badRequest(NOT_TRANSPOSABLE.formatted(instrument.name()));
        }
    }

    private static @Nullable String filename(MultipartFile file) {
        String name = Texts.clean(file.getOriginalFilename());
        return name == null || name.length() <= MAX_FILENAME_LENGTH ? name : name.substring(0, MAX_FILENAME_LENGTH);
    }
}
