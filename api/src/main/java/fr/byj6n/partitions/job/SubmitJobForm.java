package fr.byj6n.partitions.job;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;

/**
 * Champs du formulaire de dépôt (multipart), à côté du fichier.
 *
 * @param notifyByEmail courriel au membre à la fin du traitement ; sans effet pour un essai sans compte
 */
public record SubmitJobForm(
        @Nullable @Size(max = 200) String title,
        @Nullable @Size(max = 200) String composer,
        @Nullable @Size(max = 200) String arranger,
        @Nullable String instrument,
        @Nullable @Min(1) @Max(9) Integer pupitre,
        @Nullable String targetInstrument,
        @Nullable @Min(-2) @Max(2) Integer octaveShift,
        @Nullable Boolean notifyByEmail) {}
