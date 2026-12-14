package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.storage.FileStorage;
import fr.byj6n.partitions.support.ApiTest;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * Correction : le musicien remplace la lecture d'Audiveris par un MusicXML corrigé (dans MuseScore ou
 * l'éditeur de notes du site) ; le worker le contrôle et le grave, sans nouvelle reconnaissance, avant
 * comme après la publication.
 */
class JobCorrectionTest extends ApiTest {

    private static final byte[] MXL = "PK\u0003\u0004 partition corrigée".getBytes(StandardCharsets.UTF_8);

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private FileStorage storage;

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void une_partie_prete_est_remise_en_file_avec_le_musicxml_corrige() throws IOException {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        Object finished = queue(id).get("finished_at");

        MvcTestResult correction = correct(lea, id, "Marche - Trompette.mxl", MXL);

        assertThat(correction).hasStatus(HttpStatus.ACCEPTED);
        assertThat(correction).bodyJson().extractingPath("$.status").isEqualTo("PENDING");
        assertThat(correction).bodyJson().extractingPath("$.kind").isEqualTo("CORRECT");
        assertThat(correction).bodyJson().extractingPath("$.reengraving").isEqualTo(true);
        // la partie précédente reste décrite jusqu'à la nouvelle
        assertThat(correction).bodyJson().extractingPath("$.result.corrected").isEqualTo(false);
        Map<String, Object> row = queue(id);
        assertThat(row).containsEntry("kind", "CORRECT").containsEntry("attempts", 0);
        assertThat(row.get("finished_at")).isEqualTo(finished);
        // convention du worker : ResultPaths.correction
        assertThat(storage.read("results/" + id + "/correction").getContentAsByteArray())
                .isEqualTo(MXL);
    }

    @Test
    void un_musicxml_en_clair_est_accepte_aussi() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);

        for (String name : new String[] {"partie.musicxml", "PARTIE.XML"}) {
            jdbc.sql("UPDATE processing_job SET status = 'SUCCEEDED' WHERE id = ?")
                    .param(id)
                    .update();
            assertThat(correct(lea, id, name, "<score-partwise/>".getBytes(StandardCharsets.UTF_8)))
                    .hasStatus(HttpStatus.ACCEPTED);
        }
    }

    @Test
    void un_fichier_qui_n_est_pas_un_musicxml_est_refuse() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);

        assertThat(correct(lea, id, "marche.pdf", SCORE))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.NOT_MUSICXML);
        assertThat(correct(lea, id, "partie.mxl", new byte[0])).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(queue(id)).containsEntry("kind", "PROCESS");
    }

    @Test
    void une_correction_en_echec_garde_la_partie_et_dit_pourquoi() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        correct(lea, id, "partie.mxl", MXL);
        // le worker rend la partie précédente avec le message d'erreur
        jdbc.sql("UPDATE processing_job SET status = 'SUCCEEDED', error_message = ? WHERE id = ?")
                .params("Ce fichier n'est pas un MusicXML lisible.", id)
                .update();

        MvcTestResult job = mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea).exchange();

        assertThat(job).bodyJson().extractingPath("$.kind").isEqualTo("CORRECT");
        assertThat(job).bodyJson().extractingPath("$.reengraving").isEqualTo(false);
        assertThat(job)
                .bodyJson()
                .extractingPath("$.errorMessage")
                .isEqualTo("Ce fichier n'est pas un MusicXML lisible.");
    }

    @Test
    void une_partition_qui_n_est_pas_prete_ne_se_corrige_pas() {
        UUID pending = submitted(lea, Map.of());
        UUID failed = submitted(lea, Map.of());
        fixtures.fail(failed, "Aucune portée trouvée.");

        for (UUID id : new UUID[] {pending, failed}) {
            assertThat(correct(lea, id, "partie.mxl", MXL))
                    .hasStatus(HttpStatus.CONFLICT)
                    .bodyJson()
                    .extractingPath("$.detail")
                    .isEqualTo(JobService.NOT_CORRECTABLE);
        }
        assertThat(queue(pending)).containsEntry("kind", "PROCESS");
    }

    @Test
    void une_partie_publiee_se_corrige_et_le_catalogue_suit_sa_nouvelle_gravure() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        MvcTestResult published = publish(lea, id);
        String part = read(published, "$.id");
        String piece = read(published, "$.pieceId");

        assertThat(correct(lea, id, "partie.mxl", MXL)).hasStatus(HttpStatus.ACCEPTED);

        assertThat(queue(id)).containsEntry("kind", "CORRECT");
        // le catalogue sert la partie précédente pendant la correction
        assertThat(mvc.get().uri(ApiPaths.PARTS + "/" + part + "/pdf").cookie(lea))
                .hasStatusOk();
        // le worker grave la partie corrigée, cette fois sur trois pages verticales
        jdbc.sql("""
                UPDATE processing_job
                   SET status = 'SUCCEEDED',
                       result = jsonb_set(result, '{engravings,portrait,page_count}', '3')
                 WHERE id = ?
                """).param(id).update();
        assertThat(mvc.get().uri(ApiPaths.PIECES + "/" + piece).cookie(lea))
                .bodyJson()
                .extractingPath("$.parts[0].pageCounts.portrait")
                .isEqualTo(3);
    }

    @Test
    void la_partie_d_un_autre_membre_est_introuvable() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        Cookie paul = sessionFor(fixtures.musician("paul@fanfare.test"));

        assertThat(correct(paul, id, "partie.mxl", MXL)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(queue(id)).containsEntry("kind", "PROCESS");
    }

    private MvcTestResult correct(Cookie session, UUID id, String filename, byte[] content) {
        return mvc.post()
                .uri(ApiPaths.JOBS + "/" + id + "/musicxml")
                .multipart()
                .file(new MockMultipartFile("file", filename, "application/octet-stream", content))
                .cookie(session)
                .with(xsrf())
                .exchange();
    }

    private Map<String, Object> queue(UUID id) {
        return jdbc.sql("""
                SELECT kind, attempts::int AS attempts, finished_at FROM processing_job WHERE id = ?
                """).param(id).query().singleRow();
    }
}
