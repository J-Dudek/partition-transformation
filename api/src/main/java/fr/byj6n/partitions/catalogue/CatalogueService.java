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
import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class CatalogueService {

    static final String PIECE_NOT_FOUND = "Ce morceau n'existe pas.";
    static final String PART_NOT_FOUND = "Cette partie n'existe pas.";
    static final String ALREADY_PUBLISHED = "Cette partie est déjà au catalogue.";

    private final PieceRepository pieces;
    private final PartRepository parts;
    private final JobService jobs;
    private final InstrumentCatalogue instruments;
    private final FileStorage storage;
    private final Clock clock;

    CatalogueService(
            PieceRepository pieces,
            PartRepository parts,
            JobService jobs,
            InstrumentCatalogue instruments,
            FileStorage storage,
            Clock clock) {
        this.pieces = pieces;
        this.parts = parts;
        this.jobs = jobs;
        this.instruments = instruments;
        this.storage = storage;
        this.clock = clock;
    }

    /**
     * Publie la partie produite par un traitement réussi, telle qu'elle a été gravée : son en-tête
     * (titre, instrument, pupitre) est celui du PDF. Le morceau est créé s'il n'existe pas.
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
        Instant now = clock.instant();
        Piece piece = pieces.findByIdentity(metadata.title(), metadata.composer())
                .orElseGet(() -> pieces.save(
                        new Piece(metadata.title(), metadata.composer(), metadata.arranger(), actor.id(), now)));
        Part part = parts.saveAndFlush(new Part(
                piece,
                job,
                metadata.instrument(),
                metadata.pupitre(),
                metadata.partLabel(),
                result.engravings().portrait().pageCount(),
                result.engravings().landscape().pageCount(),
                actor.id(),
                now));
        return PartDto.from(part);
    }

    public List<PieceSummary> search(@Nullable String query) {
        return pieces.search(Texts.containsPattern(query));
    }

    public PieceDto piece(UUID id) {
        Piece piece = pieces.findById(id).orElseThrow(() -> ApiException.notFound(PIECE_NOT_FOUND));
        List<PartDto> ordered = parts.findByPieceId(id).stream()
                .sorted(instrumentOrder())
                .map(PartDto::from)
                .toList();
        return new PieceDto(piece.getId(), piece.getTitle(), piece.getComposer(), piece.getArranger(), ordered);
    }

    public Download download(UUID partId, FileKind kind) {
        Part part = findPart(partId);
        String path = part.getJob().outputPath(kind);
        return Download.of(storage.read(path), kind, part.getPiece().getTitle(), part.getLabel());
    }

    /** Retire une partie ; le morceau disparaît avec sa dernière partie. Les fichiers restent. */
    @Transactional
    public void delete(UUID partId) {
        Part part = findPart(partId);
        Piece piece = part.getPiece();
        parts.delete(part);
        parts.flush();
        if (parts.countByPieceId(piece.getId()) == 0) {
            pieces.delete(piece);
        }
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
