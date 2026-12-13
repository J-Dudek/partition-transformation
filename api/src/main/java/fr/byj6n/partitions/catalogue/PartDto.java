package fr.byj6n.partitions.catalogue;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

public record PartDto(
        UUID id,
        UUID pieceId,
        String label,
        @Nullable String instrument,
        @Nullable Integer pupitre,
        PageCounts pageCounts,
        Instant createdAt) {

    /** Nombre de pages du PDF dans chaque sens. */
    public record PageCounts(int portrait, int landscape) {}

    static PartDto from(Part part) {
        return new PartDto(
                part.getId(),
                part.getPiece().getId(),
                part.getLabel(),
                part.getInstrument(),
                part.getPupitre(),
                new PageCounts(part.getPortraitPageCount(), part.getLandscapePageCount()),
                part.getCreatedAt());
    }
}
