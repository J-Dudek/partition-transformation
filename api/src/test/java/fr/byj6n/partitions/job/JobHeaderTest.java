package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.support.ApiTest;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Correction de l'en-tête d'une partie prête, publiée ou non : elle est regravée, et le catalogue suit. */
class JobHeaderTest extends ApiTest {

    private static final String HEADER = """
            {"title": " La Marche ", "composer": "J. Strauss", "arranger": " ",
             "instrument": "clarinette-sib", "pupitre": 3}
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
    void la_partie_est_remise_en_file_avec_son_nouvel_en_tete() {
        UUID id = graved("Marhce", "Anonyme", "Trompette Sib 2");

        MvcTestResult corrected = correct(lea, id, HEADER);

        assertThat(corrected).hasStatus(HttpStatus.ACCEPTED);
        assertThat(corrected).bodyJson().extractingPath("$.reengraving").isEqualTo(true);
        assertThat(corrected)
                .bodyJson()
                .extractingPath("$.result.metadata.partLabel")
                .isEqualTo("Clarinette Sib 3");
        assertThat(kind(id)).isEqualTo("ENGRAVE");
        // tel que le worker le lit (header_from_metadata) ; le nom lu sur la partition est gardé
        JsonNode metadata = metadata(id);
        assertThat(metadata.get("title").stringValue()).isEqualTo("La Marche");
        assertThat(metadata.get("composer").stringValue()).isEqualTo("J. Strauss");
        assertThat(metadata.path("arranger").isValueNode()
                        && !metadata.path("arranger").isNull())
                .isFalse();
        assertThat(metadata.get("part_label").stringValue()).isEqualTo("Clarinette Sib 3");
        assertThat(metadata.get("part_name").stringValue())
                .isEqualTo(fixtures.contractExample()
                        .get("metadata")
                        .get("part_name")
                        .stringValue());
    }

    @Test
    void les_reglages_de_mise_en_page_sont_gardes() {
        UUID id = graved("Marche", "Anonyme", "Trompette Sib 2");
        jdbc.sql("UPDATE processing_job SET layout = '{\"portrait\": {\"single_page\": true}}' WHERE id = ?")
                .param(id)
                .update();

        correct(lea, id, HEADER);

        assertThat(jdbc.sql("SELECT layout #>> '{portrait,single_page}' FROM processing_job WHERE id = ?")
                        .param(id)
                        .query(String.class)
                        .single())
                .isEqualTo("true");
    }

    @Test
    void sans_instrument_la_partie_garde_le_nom_lu() {
        UUID id = graved("Marche", "Anonyme", "Trompette Sib 2");

        MvcTestResult corrected = correct(lea, id, "{\"title\": \"Marche\"}");

        assertThat(corrected)
                .bodyJson()
                .extractingPath("$.result.metadata.partLabel")
                .isEqualTo(metadata(id).get("part_name").stringValue());
    }

    @Test
    void un_en_tete_invalide_est_refuse() {
        UUID id = graved("Marche", "Anonyme", "Trompette Sib 2");

        assertThat(correct(lea, id, "{\"title\": \" \"}"))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.errors.title")
                .isEqualTo("Indiquez le titre.");
        assertThat(correct(lea, id, "{\"title\": \"Marche\", \"instrument\": \"kazoo\"}"))
                .hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(kind(id)).isEqualTo("PROCESS");
    }

    @Test
    void seul_un_depot_pret_et_visible_se_corrige() {
        UUID pending = submitted(lea, Map.of());
        UUID ready = graved("Marche", "Anonyme", "Trompette Sib 2");

        assertThat(correct(lea, pending, HEADER)).hasStatus(HttpStatus.CONFLICT);
        assertThat(correct(sessionFor(fixtures.musician("paul@fanfare.test")), ready, HEADER))
                .hasStatus(HttpStatus.NOT_FOUND);
        correct(lea, ready, HEADER);
        assertThat(correct(lea, ready, HEADER)).hasStatus(HttpStatus.CONFLICT);
    }

    @Test
    void la_seule_partie_d_un_morceau_le_renomme() {
        UUID id = graved("Marhce", "Anonyme", "Trompette Sib 2");
        String piece = read(publish(lea, id), "$.pieceId");

        correct(lea, id, HEADER);

        MvcTestResult renamed = piece(piece);
        assertThat(renamed).bodyJson().extractingPath("$.title").isEqualTo("La Marche");
        assertThat(renamed).bodyJson().extractingPath("$.composer").isEqualTo("J. Strauss");
        assertThat(renamed).bodyJson().extractingPath("$.parts[0].label").isEqualTo("Clarinette Sib 3");
        assertThat(renamed).bodyJson().extractingPath("$.parts[0].instrument").isEqualTo("clarinette-sib");
        assertThat(renamed).bodyJson().extractingPath("$.parts[0].jobId").isEqualTo(id.toString());
    }

    @Test
    void une_partie_au_titre_mal_lu_rejoint_son_morceau_et_l_ancien_disparait() {
        String marche = read(publish(lea, graved("La Marche", "J. Strauss", "Trompette Sib 1")), "$.pieceId");
        UUID misread = graved("Marhce", null, "Clarinette Sib 1");
        String orphan = read(publish(lea, misread), "$.pieceId");

        correct(lea, misread, HEADER);

        assertThat(piece(orphan)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(labels(piece(marche), "$.parts[*].label"))
                .containsExactlyInAnyOrder("Trompette Sib 1", "Clarinette Sib 3");
    }

    @Test
    void une_partie_rangee_par_erreur_quitte_le_morceau_des_autres() {
        String marche = read(publish(lea, graved("Marche", "Anonyme", "Trompette Sib 1")), "$.pieceId");
        UUID other = graved("Marche", "Anonyme", "Clarinette Sib 1");
        publish(lea, other);

        correct(lea, other, HEADER);

        assertThat(labels(piece(marche), "$.parts[*].label")).containsExactly("Trompette Sib 1");
        assertThat(labels(mvc.get().uri(ApiPaths.PIECES).cookie(lea).exchange(), "$[*].title"))
                .containsExactly("La Marche", "Marche");
    }

    @Test
    void un_auteur_corrige_vaut_pour_le_morceau_et_un_auteur_vide_ne_l_efface_pas() {
        String marche = read(publish(lea, graved("Marche", "Anonyme", "Trompette Sib 1")), "$.pieceId");
        UUID other = graved("Marche", "Anonyme", "Clarinette Sib 1");
        publish(lea, other);

        correct(lea, other, "{\"title\": \"Marche\", \"composer\": \"Anonyma\"}");
        assertThat(piece(marche)).bodyJson().extractingPath("$.composer").isEqualTo("Anonyma");

        fixtures.succeed(other, metadata -> metadata.put("title", "Marche"));
        correct(lea, other, "{\"title\": \"Marche\"}");
        assertThat(piece(marche)).bodyJson().extractingPath("$.composer").isEqualTo("Anonyma");
    }

    @Test
    void le_lien_vers_le_depot_est_reserve_a_ceux_qui_peuvent_le_corriger() {
        String marche = read(publish(lea, graved("Marche", "Anonyme", "Trompette Sib 1")), "$.pieceId");

        Cookie paul = sessionFor(fixtures.musician("paul@fanfare.test"));
        Cookie admin = sessionFor(fixtures.admin("chef@fanfare.test"));

        assertThat(mvc.get().uri(ApiPaths.PIECES + "/" + marche).cookie(paul))
                .bodyJson()
                .extractingPath("$.parts[0].jobId")
                .isNull();
        assertThat(mvc.get().uri(ApiPaths.PIECES + "/" + marche).cookie(admin))
                .bodyJson()
                .extractingPath("$.parts[0].jobId")
                .isNotNull();
    }

    private UUID graved(String title, @Nullable String composer, String label) {
        UUID job = submitted(lea, Map.of());
        fixtures.succeed(
                job,
                metadata ->
                        metadata.put("title", title).put("composer", composer).put("part_label", label));
        return job;
    }

    private MvcTestResult correct(Cookie session, UUID id, String header) {
        return mvc.put()
                .uri(ApiPaths.JOBS + "/" + id + "/header")
                .contentType(MediaType.APPLICATION_JSON)
                .content(header)
                .cookie(session)
                .with(xsrf())
                .exchange();
    }

    private MvcTestResult piece(String id) {
        return mvc.get().uri(ApiPaths.PIECES + "/" + id).cookie(lea).exchange();
    }

    private static List<String> labels(MvcTestResult result, String path) {
        return read(result, path);
    }

    private JsonNode metadata(UUID id) {
        return json.readTree(jdbc.sql("SELECT (result -> 'metadata')::text FROM processing_job WHERE id = ?")
                .param(id)
                .query(String.class)
                .single());
    }

    private String kind(UUID id) {
        return jdbc.sql("SELECT kind FROM processing_job WHERE id = ?")
                .param(id)
                .query(String.class)
                .single();
    }
}
