package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import fr.byj6n.partitions.common.ApiException;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/** Contrat avec le worker : {@code contracts/engraving.json}, exporté de pipeline/config.py et layout.py. */
class EngravingRulesTest {

    private final EngravingRules rules =
            EngravingRules.load(new WorkerJson(JsonMapper.builder().build()));

    @Test
    void les_bornes_des_reglages_viennent_du_worker() {
        assertThat(rules.staffHeightMm()).isEqualTo(new EngravingRules.Bounds(5.0, 9.6, null));
        assertThat(rules.systemSpacing()).isEqualTo(new EngravingRules.Bounds(0, 24, 4.0));
        assertThat(rules.measuresPerSystem()).isEqualTo(new EngravingRules.Bounds(1, 12, null));
        assertThat(rules.staffMmPerUnit()).isEqualTo(0.8);
        assertThat(rules.singlePage().staffHeightMm()).isEqualTo(new EngravingRules.Bounds(3.6, 9.0, null));
        assertThat(rules.singlePage().spacings().getFirst()).containsEntry("spacingSystem", 4);
    }

    @Test
    void les_options_de_verovio_de_chaque_sens_sont_transmises_telles_quelles() {
        Map<String, Object> portrait = rules.verovio().get("portrait");
        assertThat(portrait).containsEntry("pageWidth", 1480).containsEntry("breaks", "auto");
        assertThat(rules.verovio().get("landscape")).containsEntry("pageWidth", 2100);
    }

    @Test
    void des_reglages_dans_les_bornes_ou_automatiques_sont_acceptes() {
        rules.check(new LayoutSettings(5.0, 0, 1, false));
        rules.check(new LayoutSettings(9.6, 24, 12, false));
        rules.check(new LayoutSettings(null, null, null, false));
    }

    @Test
    void chaque_reglage_hors_bornes_est_explique() {
        assertRefused(
                new LayoutSettings(4.9, null, null, false),
                "La hauteur de portée doit être comprise entre 5 et 9,6 mm.");
        assertRefused(
                new LayoutSettings(null, 25, null, false),
                "L'espacement entre les lignes doit être compris entre 0 et 24.");
        assertRefused(
                new LayoutSettings(null, null, 0, false),
                "Le nombre de mesures par ligne doit être compris entre 1 et 12.");
    }

    private void assertRefused(LayoutSettings layout, String message) {
        assertThatThrownBy(() -> rules.check(layout))
                .isInstanceOf(ApiException.class)
                .hasMessage(message);
    }
}
