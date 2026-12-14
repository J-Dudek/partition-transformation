package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.Fixtures;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * Fichier qui enchaîne plusieurs parties (une par instrument ou pupitre) : le worker range chacune
 * dans son propre traitement, que le musicien relit, regrave, publie ou supprime à part.
 */
class JobPartsTest extends ApiTest {

    private static final String VISITOR = "203.0.113.7";
    private static final String CLARINET_1 = "Clarinette Sib 1";
    private static final String CLARINET_2 = "Clarinette Sib 2";

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private JobService jobs;

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void chaque_partie_du_fichier_est_un_depot_qui_mene_aux_autres() {
        UUID id = submitted(lea, Map.of());
        List<UUID> parts = fixtures.succeedParts(id, CLARINET_1, CLARINET_2);

        assertThat(mvc.get().uri(ApiPaths.JOBS).cookie(lea))
                .bodyJson()
                .extractingPath("$[*].id")
                .isEqualTo(List.of(id.toString(), parts.get(1).toString()));
        MvcTestResult second =
                mvc.get().uri(ApiPaths.JOBS + "/" + parts.get(1)).cookie(lea).exchange();
        assertThat(second).bodyJson().extractingPath("$.partNumber").isEqualTo(2);
        assertThat(second).bodyJson().extractingPath("$.originalFilename").isEqualTo("marche.pdf");
        assertThat(second)
                .bodyJson()
                .extractingPath("$.result.metadata.partLabel")
                .isEqualTo(CLARINET_2);
        assertThat(second)
                .bodyJson()
                .extractingPath("$.fileParts[*].id")
                .isEqualTo(List.of(id.toString(), parts.get(1).toString()));
        assertThat(second).bodyJson().extractingPath("$.fileParts[*].number").isEqualTo(List.of(1, 2));
        assertThat(second).bodyJson().extractingPath("$.fileParts[*].label").isEqualTo(List.of(CLARINET_1, CLARINET_2));
        MvcTestResult pdf = mvc.get()
                .uri(ApiPaths.JOBS + "/" + parts.get(1) + "/pdf")
                .cookie(lea)
                .exchange();
        assertThat(pdf).hasStatusOk();
        assertThat(pdf.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.PORTRAIT_PDF);
    }

    @Test
    void un_depot_d_une_seule_partie_n_a_que_lui_dans_son_fichier() {
        UUID id = submitted(lea, Map.of());

        MvcTestResult job = mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea).exchange();

        assertThat(job).bodyJson().extractingPath("$.partNumber").isEqualTo(1);
        assertThat(job).bodyJson().extractingPath("$.fileParts[*].id").isEqualTo(List.of(id.toString()));
        assertThat(job).bodyJson().extractingPath("$.fileParts[0].label").isNull();
    }

    @Test
    void le_fichier_depose_reste_tant_qu_une_de_ses_parties_existe() {
        UUID id = submitted(lea, Map.of());
        List<UUID> parts = fixtures.succeedParts(id, CLARINET_1, CLARINET_2);

        assertThat(delete(parts.getFirst())).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(fixtures.storage("results/" + id)).doesNotExist();
        assertThat(fixtures.storage("uploads/" + id + "/depot")).exists();
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + parts.get(1)).cookie(lea))
                .bodyJson()
                .extractingPath("$.fileParts[*].number")
                .isEqualTo(List.of(2));

        assertThat(delete(parts.get(1))).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(fixtures.storage("results/" + parts.get(1))).doesNotExist();
        assertThat(fixtures.storage("uploads/" + id)).doesNotExist();
    }

    @Test
    void chaque_partie_se_publie_a_part() {
        UUID id = submitted(lea, Map.of());
        List<UUID> parts = fixtures.succeedParts(id, CLARINET_1, CLARINET_2);

        assertThat(publish(lea, parts.get(1))).hasStatus(HttpStatus.CREATED);

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + parts.get(1)).cookie(lea))
                .bodyJson()
                .extractingPath("$.partId")
                .isNotNull();
        assertThat(delete(parts.getFirst())).hasStatus(HttpStatus.NO_CONTENT);
    }

    @Test
    void les_parties_d_un_essai_s_ouvrent_par_son_lien() {
        String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
        UUID first = fixtures.trialId(token);
        List<UUID> parts = fixtures.succeedParts(first, CLARINET_1, CLARINET_2);

        MvcTestResult trial = mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token).exchange();
        assertThat(trial).bodyJson().extractingPath("$.partNumber").isEqualTo(1);
        assertThat(trial).bodyJson().extractingPath("$.fileParts[*].number").isEqualTo(List.of(1, 2));
        assertThat(trial).bodyJson().extractingPath("$.fileParts[*].label").isEqualTo(List.of(CLARINET_1, CLARINET_2));
        assertThat(trial).bodyJson().doesNotHavePath("$.fileParts[0].id");

        MvcTestResult second = mvc.get()
                .uri(ApiPaths.PUBLIC_JOBS + "/" + token)
                .param("part", "2")
                .exchange();
        assertThat(second).bodyJson().extractingPath("$.partNumber").isEqualTo(2);
        assertThat(second)
                .bodyJson()
                .extractingPath("$.result.metadata.partLabel")
                .isEqualTo(CLARINET_2);
        assertThat(second).bodyJson().extractingPath("$.expiresAt").isNotNull();
        assertThat(mvc.get()
                        .uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/musicxml")
                        .param("part", "2"))
                .hasStatusOk();
        MvcTestResult original = mvc.get()
                .uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/original/1")
                .param("part", "2")
                .exchange();
        assertThat(original.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.originalPage(parts.get(1), 1));
        assertThat(mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token).param("part", "3"))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void une_partie_d_un_essai_se_regrave_seule() {
        String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
        List<UUID> parts = fixtures.succeedParts(fixtures.trialId(token), CLARINET_1, CLARINET_2);

        MvcTestResult engraving = mvc.post()
                .uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/engraving")
                .param("part", "2")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"portrait\": {}, \"landscape\": {}}")
                .with(xsrf())
                .with(from(VISITOR))
                .exchange();

        assertThat(engraving).hasStatus(HttpStatus.ACCEPTED);
        assertThat(engraving).bodyJson().extractingPath("$.partNumber").isEqualTo(2);
        assertThat(kinds(parts)).containsExactly("PROCESS", "ENGRAVE");
    }

    @Test
    void la_purge_efface_toutes_les_parties_d_un_essai_et_son_fichier() {
        String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
        UUID first = fixtures.trialId(token);
        fixtures.succeedParts(first, CLARINET_1, CLARINET_2);
        jdbc.sql("UPDATE processing_job SET finished_at = ?")
                .param(OffsetDateTime.ofInstant(clock.instant().minus(Duration.ofHours(25)), clock.getZone()))
                .update();

        assertThat(jobs.purgeExpiredTrials()).isEqualTo(2);

        assertThat(jdbc.sql("SELECT count(*) FROM processing_job")
                        .query(Long.class)
                        .single())
                .isZero();
        assertThat(fixtures.storage("uploads/" + first)).doesNotExist();
    }

    private MvcTestResult delete(UUID job) {
        return mvc.delete()
                .uri(ApiPaths.JOBS + "/" + job)
                .cookie(lea)
                .with(xsrf())
                .exchange();
    }

    private List<String> kinds(List<UUID> parts) {
        return parts.stream()
                .map(part -> jdbc.sql("SELECT kind FROM processing_job WHERE id = ?")
                        .param(part)
                        .query(String.class)
                        .single())
                .toList();
    }
}
