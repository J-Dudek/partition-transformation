package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.job.JobResult;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** @param jobId dépôt dont vient la partie, pour ceux qui peuvent la corriger */
public record PartDto(
        UUID id,
        UUID pieceId,
        String label,
        @Nullable String instrument,
        @Nullable Integer pupitre,
        PageCounts pageCounts,
        Instant createdAt,
        @Nullable UUID jobId) {

    /** Nombre de pages du PDF dans chaque sens. */
    public record PageCounts(int portrait, int landscape) {}

    /** @param result dernier résultat du traitement de la partie : celui des PDF servis */
    static PartDto from(Part part, JobResult result, @Nullable UUID jobId) {
        return new PartDto(
                part.getId(),
                part.getPiece().getId(),
                part.getLabel(),
                part.getInstrument(),
                part.getPupitre(),
                new PageCounts(
                        result.engravings().portrait().pageCount(),
                        result.engravings().landscape().pageCount()),
                part.getCreatedAt(),
                jobId);
    }
}
