package fr.byj6n.partitions.job;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import fr.byj6n.partitions.instrument.Instrument;
import fr.byj6n.partitions.storage.PartHeader;
import java.util.List;
import java.util.Objects;
import org.jspecify.annotations.Nullable;

/**
 * Résultat d'un traitement réussi, tel que le worker l'écrit dans {@code processing_job.result}
 * (contrat : {@code contracts/job-result.example.json}, produit par {@code jobs.model.describe_result}).
 *
 * @param originalPages pages de l'original d'où vient la partie, montrées à côté de la gravure ; aucune
 *     pour un traitement plus ancien ou quand le worker n'a pas pu les apparier
 * @param measures cadre de chaque mesure sur l'original, quand Audiveris les a placées sans ambiguïté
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
        @JsonSetter(nulls = Nulls.AS_EMPTY) List<MeasureBox> measures,
        @JsonSetter(nulls = Nulls.AS_EMPTY) boolean corrected) {

    /** Gravure de la partie dans chaque sens de page A5. */
    public record Engravings(Engraving portrait, Engraving landscape) {}

    /** @param layout réglages demandés par le musicien ; absent pour un traitement plus ancien */
    public record Engraving(
            int pageCount, double staffHeightMm, @Nullable LayoutSettings layout) {}

    /**
     * @param partName nom de la partie lu sur la partition
     * @param partLabel libellé imprimé dans l'en-tête, par exemple « Trompette Sib 2 »
     */
    public record Metadata(
            String title,
            @Nullable String composer,
            @Nullable String arranger,
            @Nullable String partName,
            @Nullable String instrument,
            @Nullable Integer pupitre,
            String partLabel) {

        /** Libellé d'une partie dont ni l'instrument ni le nom ne sont connus. */
        private static final String DEFAULT_LABEL = "Partie";

        /**
         * En-tête corrigé par le musicien ; le libellé suit la même règle que celui du worker
         * ({@code ScoreMetadata.part_label} dans worker/pipeline/metadata.py).
         */
        Metadata corrected(
                String title,
                @Nullable String composer,
                @Nullable String arranger,
                @Nullable Instrument instrument,
                @Nullable Integer pupitre) {
            String label;
            if (instrument == null) {
                label = Objects.requireNonNullElse(partName, DEFAULT_LABEL);
            } else {
                label = pupitre == null ? instrument.name() : instrument.name() + " " + pupitre;
            }
            return new Metadata(
                    title, composer, arranger, partName, instrument == null ? null : instrument.key(), pupitre, label);
        }

        public PartHeader header() {
            return new PartHeader(title, composer, arranger, partLabel);
        }
    }

    /**
     * Cadre d'une mesure sur l'original, en fractions de la largeur et de la hauteur de sa page.
     *
     * @param measure numéro de la mesure, celui des anomalies
     * @param page page de l'original, à partir de 1
     */
    public record MeasureBox(int measure, int page, double x, double y, double width, double height) {}

    /** @param severity « avertissement » ou « erreur » */
    public record Issue(
            String severity,
            String code,
            String message,
            @Nullable Integer measure,
            @Nullable String part) {}
}
