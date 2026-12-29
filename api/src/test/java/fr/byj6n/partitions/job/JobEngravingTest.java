package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.security.RateLimitFilter;
import fr.byj6n.partitions.support.ApiTest;
import jakarta.servlet.http.Cookie;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.json.JsonMapper;

/**
 * Regravure : une partie reconnue est remise en page avec les réglages du musicien (taille de la
 * musique, espacement, mesures par ligne), sans nouvelle reconnaissance, publiée ou non.
 */
class JobEngravingTest extends ApiTest {

    private static final String VISITOR = "203.0.113.7";
    private static final String SETTINGS = """
            {"portrait": {"staffHeightMm": 7.2, "systemSpacing": null, "measuresPerSystem": 4},
             "landscape": {"singlePage": true}}
            """;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private JsonMapper json;

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void une_partie_prete_est_remise_en_file_avec_les_reglages_du_musicien() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        Object finished = queue(id).get("finished_at");

        MvcTestResult engraving = engrave(lea, id, SETTINGS);

        assertThat(engraving).hasStatus(HttpStatus.ACCEPTED);
        assertThat(engraving).bodyJson().extractingPath("$.status").isEqualTo("PENDING");
        assertThat(engraving).bodyJson().extractingPath("$.reengraving").isEqualTo(true);
        // la gravure précédente reste décrite jusqu'à la nouvelle
        assertThat(engraving)
                .bodyJson()
                .extractingPath("$.result.engravings.portrait.pageCount")
                .isEqualTo(2);
        Map<String, Object> row = queue(id);
        assertThat(row).containsEntry("kind", "ENGRAVE").containsEntry("attempts", 0);
        assertThat(row.get("finished_at")).isEqualTo(finished);
        assertThat(json.readTree((String) row.get("layout"))).isEqualTo(json.readTree("""
                {"portrait": {"staff_height_mm": 7.2, "system_spacing": null, "measures_per_system": 4, "single_page": false},
                 "landscape": {"staff_height_mm": null, "system_spacing": null, "measures_per_system": null, "single_page": true}}
                """));
    }

    @Test
    void une_regravure_terminee_ou_en_echec_n_est_plus_en_cours() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        engrave(lea, id, SETTINGS);
        // le worker rend la partie avec sa gravure précédente et le message d'erreur
        jdbc.sql("UPDATE processing_job SET status = 'SUCCEEDED', error_message = ? WHERE id = ?")
                .params("Mise en page impossible.", id)
                .update();

        MvcTestResult job = mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea).exchange();

        assertThat(job).bodyJson().extractingPath("$.status").isEqualTo("SUCCEEDED");
        assertThat(job).bodyJson().extractingPath("$.reengraving").isEqualTo(false);
        assertThat(job).bodyJson().extractingPath("$.errorMessage").isEqualTo("Mise en page impossible.");
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id + "/pdf").cookie(lea)).hasStatusOk();
    }

    @Test
    void des_reglages_hors_bornes_sont_refuses() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);

        assertThat(engrave(lea, id, """
                        {"portrait": {"staffHeightMm": 4}, "landscape": {}}
                        """))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo("La hauteur de portée doit être comprise entre 5 et 9,6 mm.");
        assertThat(engrave(lea, id, """
                        {"portrait": {}, "landscape": {"measuresPerSystem": 13}}
                        """)).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(engrave(lea, id, """
                        {"portrait": {}}
                        """)).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(queue(id)).containsEntry("kind", "PROCESS");
    }

    @Test
    void une_partition_qui_n_est_pas_prete_ne_se_regrave_pas() {
        UUID pending = submitted(lea, Map.of());
        UUID failed = submitted(lea, Map.of());
        fixtures.fail(failed, "Aucune portée trouvée.");

        for (UUID id : new UUID[] {pending, failed}) {
            assertThat(engrave(lea, id, SETTINGS))
                    .hasStatus(HttpStatus.CONFLICT)
                    .bodyJson()
                    .extractingPath("$.detail")
                    .isEqualTo(JobService.NOT_ENGRAVABLE);
        }
        assertThat(queue(pending)).containsEntry("kind", "PROCESS");
    }

    @Test
    void une_partie_publiee_se_regrave_et_reste_au_catalogue() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        String part = read(publish(lea, id), "$.id");

        MvcTestResult engraving = engrave(lea, id, SETTINGS);

        assertThat(engraving).hasStatus(HttpStatus.ACCEPTED);
        assertThat(engraving).bodyJson().extractingPath("$.partId").isEqualTo(part);
        assertThat(queue(id)).containsEntry("kind", "ENGRAVE");
        assertThat(mvc.get().uri(ApiPaths.PARTS + "/" + part + "/pdf").cookie(lea))
                .hasStatusOk();
    }

    @Test
    void la_partie_d_un_autre_membre_est_introuvable() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        Cookie paul = sessionFor(fixtures.musician("paul@fanfare.test"));

        assertThat(engrave(paul, id, SETTINGS)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void un_essai_sans_compte_se_regrave_par_son_lien_sans_repousser_son_expiration() {
        String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
        fixtures.succeed(fixtures.trialId(token));
        String expiry = read(mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token).exchange(), "$.expiresAt");

        MvcTestResult engraving = engravePublic(token, SETTINGS);

        assertThat(engraving).hasStatus(HttpStatus.ACCEPTED);
        assertThat(engraving).bodyJson().extractingPath("$.reengraving").isEqualTo(true);
        assertThat(engraving).bodyJson().extractingPath("$.expiresAt").isEqualTo(expiry);
        assertThat(engravePublic("jeton-invente", SETTINGS)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void trente_regravures_par_jour_depuis_une_meme_adresse() {
        String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
        fixtures.succeed(fixtures.trialId(token));
        for (int request = 0; request < 30; request++) {
            assertThat(engravePublic(token, SETTINGS).getResponse().getStatus())
                    .isNotEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        }

        assertThat(engravePublic(token, SETTINGS))
                .hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(RateLimitFilter.TOO_MANY_ENGRAVINGS);
    }

    @Test
    void les_regles_de_gravure_servent_a_l_apercu_sans_compte() {
        MvcTestResult rules = mvc.get().uri(ApiPaths.ENGRAVING).exchange();

        assertThat(rules).hasStatusOk();
        assertThat(rules).bodyJson().extractingPath("$.staffHeightMm.min").isEqualTo(5.0);
        assertThat(rules).bodyJson().extractingPath("$.systemSpacing.default").isEqualTo(4.0);
        assertThat(rules)
                .bodyJson()
                .extractingPath("$.verovio.portrait.pageWidth")
                .isEqualTo(1480);
    }

    private MvcTestResult engrave(Cookie session, UUID id, String settings) {
        return mvc.post()
                .uri(ApiPaths.JOBS + "/" + id + "/engraving")
                .contentType(MediaType.APPLICATION_JSON)
                .content(settings)
                .cookie(session)
                .with(xsrf())
                .exchange();
    }

    private MvcTestResult engravePublic(String token, String settings) {
        return mvc.post()
                .uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/engraving")
                .contentType(MediaType.APPLICATION_JSON)
                .content(settings)
                .with(xsrf())
                .with(from(VISITOR))
                .exchange();
    }

    private Map<String, Object> queue(UUID id) {
        return jdbc.sql("""
                SELECT kind, layout::text AS layout, attempts::int AS attempts, finished_at
                  FROM processing_job WHERE id = ?
                """).param(id).query().singleRow();
    }
}
