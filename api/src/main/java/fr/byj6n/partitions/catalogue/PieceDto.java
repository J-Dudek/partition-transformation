package fr.byj6n.partitions.catalogue;

import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** @param parts des aigus aux percussions, puis par pupitre */
public record PieceDto(
        UUID id,
        String title,
        @Nullable String composer,
        @Nullable String arranger,
        List<PartDto> parts) {}
