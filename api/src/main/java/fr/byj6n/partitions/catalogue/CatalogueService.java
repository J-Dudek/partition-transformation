package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.instrument.InstrumentCatalogue;
import fr.byj6n.partitions.job.JobResult;
import fr.byj6n.partitions.job.JobService;
import fr.byj6n.partitions.job.JobStatus;
import fr.byj6n.partitions.job.ProcessingJob;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.storage.Download;
import fr.byj6n.partitions.storage.FileKind;
import fr.byj6n.partitions.storage.FileStorage;
import fr.byj6n.partitions.storage.Orientation;
import java.time.Clock;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class CatalogueService {

    public static final String PIECE_NOT_FOUND = "Ce morceau n'existe pas.";
    static final String PART_NOT_FOUND = "Cette partie n'existe pas.";
    static final String ALREADY_PUBLISHED = "Cette partie est déjà au catalogue.";

    private final PieceRepository pieces;
    private final PieceRegistry registry;
    private final PartRepository parts;
    private final JobService jobs;
    private final InstrumentCatalogue instruments;
    private final FileStorage storage;
    private final Clock clock;

    CatalogueService(
            PieceRepository pieces,
            PieceRegistry registry,
            PartRepository parts,
            JobService jobs,
            InstrumentCatalogue instruments,
            FileStorage storage,
            Clock clock) {
        this.pieces = pieces;
        this.registry = registry;
        this.parts = parts;
        this.jobs = jobs;
        this.instruments = instruments;
        this.storage = storage;
        this.clock = clock;
    }

    /**
     * Publie la partie produite par un traitement réussi, telle qu'elle a été gravée : son en-tête
     * (titre, instrument, pupitre) est celui du PDF. Elle rejoint le morceau de même titre et de même
     * compositeur, même mal lu ({@link PieceIdentity}), qui est créé s'il n'existe pas.
     */
    @Transactional
    public PartDto publish(MemberIdentity actor, UUID jobId) {
        ProcessingJob job = jobs.findVisible(actor, jobId);
        JobResult result = jobs.result(job);
        if (parts.existsByJobId(jobId)) {
            throw ApiException.conflict(ALREADY_PUBLISHED);
        }
        return publish(actor, job, result);
    }

    /**
     * Publie chaque partie prête du fichier dont vient ce traitement et pas encore au catalogue (celles
     * en échec sont laissées) ; refusé tant qu'une partie est en cours de traitement.
     *
     * @return les parties publiées, dans l'ordre du fichier
     */
    @Transactional
    public List<PartDto> publishFile(MemberIdentity actor, UUID jobId) {
        List<ProcessingJob> file = jobs.fileOf(actor, jobId);
        if (file.stream()
                .anyMatch(job -> job.getStatus() == JobStatus.PENDING || job.getStatus() == JobStatus.RUNNING)) {
            throw ApiException.conflict(JobService.FILE_IN_PROGRESS);
        }
        return file.stream()
                .filter(job -> job.getStatus() == JobStatus.SUCCEEDED && !parts.existsByJobId(job.getId()))
                .map(job -> publish(actor, job, jobs.result(job)))
                .toList();
    }

    private PartDto publish(MemberIdentity actor, ProcessingJob job, JobResult result) {
        JobResult.Metadata metadata = result.metadata();
        Part part = parts.saveAndFlush(new Part(
                registry.join(metadata, actor.id()),
                job,
                metadata.instrument(),
                metadata.pupitre(),
                metadata.partLabel(),
                actor.id(),
                clock.instant()));
        return toDto(part, result, actor);
    }

    public List<PieceSummary> search(@Nullable String query) {
        return pieces.search(Texts.containsPattern(query));
    }

    public PieceDto piece(MemberIdentity actor, UUID id) {
        Piece piece = findPiece(id);
        List<PartDto> ordered = orderedParts(id)
                .map(part -> toDto(part, jobs.lastResult(part.getJob()), actor))
                .toList();
        return new PieceDto(piece.getId(), piece.getTitle(), piece.getComposer(), piece.getArranger(), ordered);
    }

    /** Refuse une liste de morceaux dont l'un n'est pas au catalogue. */
    public void requirePieces(Collection<UUID> ids) {
        if (pieces.countByIdIn(ids) != ids.size()) {
            throw ApiException.notFound(PIECE_NOT_FOUND);
        }
    }

    public Download download(UUID partId, FileKind kind) {
        return download(findPart(partId), kind);
    }

    /**
     * PDF des parties d'un morceau en une archive ZIP.
     *
     * @param instrument clé du seul instrument voulu (toutes ses voix), ou rien pour tous
     * @param orientation seul sens de page voulu, ou rien pour les deux
     */
    public Download archive(UUID pieceId, @Nullable String instrument, @Nullable Orientation orientation) {
        Piece piece = findPiece(pieceId);
        List<Orientation> orientations = orientation == null ? List.of(Orientation.values()) : List.of(orientation);
        List<Download> pdfs = orderedParts(pieceId)
                .filter(part -> instrument == null || instrument.equals(part.getInstrument()))
                .flatMap(part -> orientations.stream().map(sense -> download(part, sense.pdf())))
                .toList();
        if (pdfs.isEmpty()) {
            throw ApiException.notFound(PART_NOT_FOUND);
        }
        return Download.archive(pdfs, piece.getTitle());
    }

    private Download download(Part part, FileKind kind) {
        String path = part.getJob().outputPath(kind);
        return Download.of(storage.read(path), kind, part.header());
    }

    /** Retire une partie ; le morceau disparaît avec sa dernière partie. Les fichiers restent. */
    @Transactional
    public void delete(UUID partId) {
        Part part = findPart(partId);
        Piece piece = part.getPiece();
        parts.delete(part);
        parts.flush();
        registry.removeIfEmpty(piece);
    }

    /** Seuls le membre qui a déposé la partie et les administrateurs reçoivent le lien vers son dépôt. */
    private static PartDto toDto(Part part, JobResult result, MemberIdentity actor) {
        ProcessingJob job = part.getJob();
        return PartDto.from(part, result, job.isVisibleTo(actor) ? job.getId() : null);
    }

    private Piece findPiece(UUID id) {
        return pieces.findById(id).orElseThrow(() -> ApiException.notFound(PIECE_NOT_FOUND));
    }

    private Stream<Part> orderedParts(UUID pieceId) {
        return parts.findByPieceId(pieceId).stream().sorted(instrumentOrder());
    }

    private Part findPart(UUID id) {
        return parts.findById(id).orElseThrow(() -> ApiException.notFound(PART_NOT_FOUND));
    }

    /** Des aigus aux percussions, puis par pupitre. */
    private Comparator<Part> instrumentOrder() {
        return Comparator.comparingInt((Part part) -> instruments.position(part.getInstrument()))
                .thenComparing(part -> Objects.requireNonNullElse(part.getPupitre(), 0))
                .thenComparing(Part::getLabel);
    }
}
