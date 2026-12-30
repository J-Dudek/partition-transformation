package fr.byj6n.partitions.programme;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** @param pieceIds morceaux du catalogue, dans l'ordre du concert */
public record ProgrammeRequest(
        @NotBlank(message = "Donnez un nom au programme.") @Size(max = 120)
        String name,

        @Nullable LocalDate date,
        @NotNull @Size(max = 100) List<@NotNull UUID> pieceIds) {}
