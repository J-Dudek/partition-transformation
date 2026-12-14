package fr.byj6n.partitions.job;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Résultat d'un traitement réussi, tel que le worker l'écrit dans {@code processing_job.result}
 * (contrat : {@code contracts/job-result.example.json}, produit par {@code jobs.model.describe_result}).
 *
 * @param originalPages pages de l'original d'où vient la partie, montrées à côté de la gravure ; aucune
 *     pour un traitement plus ancien ou quand le worker n'a pas pu les apparier
 * @param corrected les notes viennent du MusicXML corrigé par le musicien, plus de la reconnaissance
 */
public record JobResult(
        Metadata metadata,
        List<Issue> issues,
        boolean needsReview,
        Engravings engravings,
        @Nullable String transposition,
        List<Integer> skippedPages,
        @JsonSetter(nulls = Nulls.AS_EMPTY) int originalPages,
        @JsonSetter(nulls = Nulls.AS_EMPTY) boolean corrected) {

    /** Gravure de la partie dans chaque sens de page A5. */
    public record Engravings(Engraving portrait, Engraving landscape) {}

    /** @param layout réglages demandés par le musicien ; absent pour un traitement plus ancien */
    public record Engraving(
            int pageCount, double staffHeightMm, @Nullable LayoutSettings layout) {}

    /** @param partLabel libellé imprimé dans l'en-tête, par exemple « Trompette Sib 2 » */
    public record Metadata(
            String title,
            @Nullable String composer,
            @Nullable String arranger,
            @Nullable String partName,
            @Nullable String instrument,
            @Nullable Integer pupitre,
            String partLabel) {}

    /** @param severity « avertissement » ou « erreur » */
    public record Issue(
            String severity,
            String code,
            String message,
            @Nullable Integer measure,
            @Nullable String part) {}
}
