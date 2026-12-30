package fr.byj6n.partitions.job;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;

/**
 * En-tête corrigé par le musicien. Contrairement au dépôt, un champ vide n'est pas relu sur la
 * partition : il disparaît de l'en-tête.
 *
 * @param instrument clé d'un instrument du catalogue ; sans lui, la partie garde le nom lu
 */
public record HeaderRequest(
        @NotBlank(message = "Indiquez le titre.") @Size(max = 200)
        String title,

        @Nullable @Size(max = 200) String composer,
        @Nullable @Size(max = 200) String arranger,
        @Nullable String instrument,
        @Nullable @Min(1) @Max(9) Integer pupitre) {}
