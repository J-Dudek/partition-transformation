package fr.byj6n.partitions.catalogue;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

public record PieceSummary(
        UUID id,
        String title,
        @Nullable String composer,
        @Nullable String arranger,
        long partCount) {}
