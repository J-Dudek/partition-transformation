package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.support.Fixtures;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.databind.json.JsonMapper;

/** Contrat avec le worker : {@code contracts/job-result.example.json}, vérifié aussi côté Python. */
class WorkerJsonTest {

    private static final LayoutSettings AUTOMATIC = new LayoutSettings(null, null, null, false);

    private final WorkerJson worker = new WorkerJson(JsonMapper.builder().build());

    @Test
    void le_resultat_d_exemple_du_worker_est_lu_entierement() throws IOException {
        String example = new ClassPathResource(Fixtures.CONTRACT_EXAMPLE).getContentAsString(StandardCharsets.UTF_8);

        JobResult result = worker.read(example, JobResult.class);

        assertThat(result.metadata())
                .isEqualTo(new JobResult.Metadata(
                        "Marche", "Anonyme", null, "Trompette 2", "trompette-sib", 2, "Trompette Sib 2"));
        assertThat(result.issues())
                .containsExactly(
                        new JobResult.Issue("avertissement", "duree-mesure", "Mesure 4 : …", 4, "Trompette 2"));
        assertThat(result.needsReview()).isFalse();
        assertThat(result.engravings())
                .isEqualTo(new JobResult.Engravings(
                        new JobResult.Engraving(2, 7.03, AUTOMATIC), new JobResult.Engraving(3, 6.51, AUTOMATIC)));
        assertThat(result.transposition()).isEqualTo("P5");
        assertThat(result.skippedPages()).containsExactly(0);
        assertThat(result.originalPages()).isEqualTo(2);
        assertThat(result.measures()).containsExactly(new JobResult.MeasureBox(4, 2, 0.1235, 0.25, 0.2, 0.0612));
        assertThat(result.corrected()).isFalse();
    }

    @Test
    void un_resultat_d_avant_les_pages_originales_n_en_a_aucune() {
        String json = """
                {"metadata": {"title": "Marche", "part_label": "Tuba"},
                 "issues": [], "needs_review": false,
                 "engravings": {"portrait": {"page_count": 1, "staff_height_mm": 6.5},
                                "landscape": {"page_count": 1, "staff_height_mm": 6.2}},
                 "transposition": null, "skipped_pages": []}
                """;

        JobResult result = worker.read(json, JobResult.class);

        assertThat(result.originalPages()).isZero();
        assertThat(result.measures()).isEmpty();
        assertThat(result.corrected()).isFalse();
    }

    @Test
    void un_champ_ajoute_par_une_version_plus_recente_du_worker_est_ignore() {
        String json = """
                {"metadata": {"title": "Marche", "part_label": "Tuba", "nouveau": 1},
                 "issues": [], "needs_review": true,
                 "engravings": {"portrait": {"page_count": 1, "staff_height_mm": 6.5},
                                "landscape": {"page_count": 1, "staff_height_mm": 6.2},
                                "a4": {"page_count": 1, "staff_height_mm": 8.0}},
                 "transposition": null, "skipped_pages": [], "duree_s": 42}
                """;

        JobResult result = worker.read(json, JobResult.class);

        assertThat(result.metadata().partLabel()).isEqualTo("Tuba");
        assertThat(result.metadata().composer()).isNull();
        assertThat(result.issues()).isEqualTo(List.of());
        assertThat(result.needsReview()).isTrue();
        assertThat(result.engravings().portrait().layout()).isNull(); // traité avant les réglages manuels
    }

    @Test
    void les_reglages_d_une_regravure_sont_ecrits_comme_le_worker_les_lit() {
        String json = worker.write(new EngravingRequest(new LayoutSettings(7.2, null, 4, false), AUTOMATIC));

        JsonMapper plain = JsonMapper.builder().build();
        assertThat(plain.readTree(json)).isEqualTo(plain.readTree("""
                {"portrait": {"staff_height_mm": 7.2, "system_spacing": null, "measures_per_system": 4, "single_page": false},
                 "landscape": {"staff_height_mm": null, "system_spacing": null, "measures_per_system": null, "single_page": false}}
                """));
    }
}
