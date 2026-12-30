package fr.byj6n.partitions.job;

import com.fasterxml.jackson.annotation.JsonProperty;
import fr.byj6n.partitions.common.ApiException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.ClassPathResource;

/**
 * Bornes des réglages de mise en page laissés au musicien, et options de Verovio de chaque sens de
 * page. La source est le worker ({@code pipeline/config.py}, {@code pipeline/layout.py}), exportée
 * dans {@code contracts/engraving.json} : l'API refuse une demande hors bornes, l'interface
 * prévisualise la gravure avec les mêmes options que le worker.
 *
 * @param singlePage recherche de la gravure la plus lisible sur une seule page
 * @param staffMmPerUnit hauteur de portée en mm pour une unité de taille de Verovio (option {@code unit})
 * @param verovio options de Verovio par sens de page ({@code portrait}, {@code landscape})
 */
public record EngravingRules(
        Bounds staffHeightMm,
        Bounds systemSpacing,
        Bounds measuresPerSystem,
        SinglePage singlePage,
        double staffMmPerUnit,
        Map<String, Map<String, Object>> verovio) {

    static final String RESOURCE = "contracts/engraving.json";

    /** @param standard valeur par défaut, quand le worker ne la calcule pas */
    public record Bounds(
            double min,
            double max,
            @JsonProperty("default") @Nullable Double standard) {

        void check(@Nullable Number value, String message) {
            if (value != null && (value.doubleValue() < min || value.doubleValue() > max)) {
                throw ApiException.badRequest(message.formatted(decimal(min), decimal(max)));
            }
        }

        private static String decimal(double value) {
            return NumberFormat.getNumberInstance(Locale.FRANCE).format(value);
        }
    }

    /**
     * @param precisionMm précision de la recherche de la taille
     * @param sizeTolerance part de la taille cédée pour un espacement plus aéré
     * @param spacings options de Verovio de chaque espacement essayé, du plus aéré au plus serré
     */
    public record SinglePage(
            Bounds staffHeightMm, double precisionMm, double sizeTolerance, List<Map<String, Object>> spacings) {}

    static EngravingRules load(WorkerJson json) {
        try {
            String contract = new ClassPathResource(RESOURCE).getContentAsString(StandardCharsets.UTF_8);
            return json.read(contract, EngravingRules.class);
        } catch (IOException exception) {
            throw new UncheckedIOException("règles de gravure illisibles : " + RESOURCE, exception);
        }
    }

    /** Refuse en 400 un réglage hors bornes ; le worker applique les mêmes. */
    void check(LayoutSettings layout) {
        staffHeightMm.check(layout.staffHeightMm(), "La hauteur de portée doit être comprise entre %s et %s mm.");
        systemSpacing.check(layout.systemSpacing(), "L'espacement entre les lignes doit être compris entre %s et %s.");
        measuresPerSystem.check(
                layout.measuresPerSystem(), "Le nombre de mesures par ligne doit être compris entre %s et %s.");
    }
}
