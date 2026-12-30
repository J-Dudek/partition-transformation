package fr.byj6n.partitions.programme;

import java.time.LocalDate;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

public record ProgrammeSummary(
        UUID id, String name, @Nullable LocalDate date, long pieceCount) {}
