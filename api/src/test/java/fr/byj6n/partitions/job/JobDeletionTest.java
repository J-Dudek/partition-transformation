package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.support.ApiTest;
import jakarta.servlet.http.Cookie;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class JobDeletionTest extends ApiTest {

    @Autowired
    private JdbcClient jdbc;

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void un_depot_traite_disparait_avec_ses_fichiers() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);

        assertThat(delete(lea, id)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.JOBS).cookie(lea))
                .bodyJson()
                .extractingPath("$")
                .asArray()
                .isEmpty();
        assertThat(fixtures.storage("uploads/" + id)).doesNotExist();
        assertThat(fixtures.storage("results/" + id)).doesNotExist();
    }

    @Test
    void un_depot_en_attente_ou_en_echec_se_supprime_aussi() {
        UUID pending = submitted(lea, Map.of());
        UUID failed = submitted(lea, Map.of());
        fixtures.fail(failed, "Aucune portée trouvée.");

        assertThat(delete(lea, pending)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(delete(lea, failed)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(exists(pending)).isFalse();
        assertThat(exists(failed)).isFalse();
        assertThat(fixtures.storage("uploads/" + pending)).doesNotExist();
    }

    @Test
    void un_depot_en_cours_de_traitement_est_garde() {
        UUID id = submitted(lea, Map.of());
        fixtures.start(id);

        assertThat(delete(lea, id))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.IN_PROGRESS);
        assertThat(exists(id)).isTrue();
        assertThat(fixtures.storage("uploads/" + id + "/depot")).exists();
    }

    @Test
    void un_depot_publie_reste_tant_que_sa_partie_est_au_catalogue() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeed(id);
        String part = read(publish(lea, id), "$.id");

        assertThat(delete(lea, id))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.PUBLISHED);
        assertThat(mvc.get().uri(ApiPaths.PARTS + "/" + part + "/pdf").cookie(lea))
                .hasStatusOk();

        Cookie admin = sessionFor(fixtures.admin("chef@fanfare.test"));
        mvc.delete().uri(ApiPaths.PARTS + "/" + part).cookie(admin).with(xsrf()).exchange();
        assertThat(delete(lea, id)).hasStatus(HttpStatus.NO_CONTENT);
    }

    @Test
    void le_depot_d_un_autre_musicien_est_introuvable() {
        UUID id = submitted(lea, Map.of());
        Cookie paul = sessionFor(fixtures.musician("paul@fanfare.test"));

        assertThat(delete(paul, id))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.NOT_FOUND);
        assertThat(exists(id)).isTrue();
    }

    @Test
    void un_administrateur_supprime_le_depot_d_un_musicien() {
        UUID id = submitted(lea, Map.of());
        Cookie admin = sessionFor(fixtures.admin("chef@fanfare.test"));

        assertThat(delete(admin, id)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(exists(id)).isFalse();
    }

    @Test
    void un_visiteur_ne_supprime_rien() {
        UUID id = submitted(lea, Map.of());

        assertThat(mvc.delete().uri(ApiPaths.JOBS + "/" + id).with(xsrf())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(exists(id)).isTrue();
    }

    private MvcTestResult delete(Cookie session, UUID id) {
        return mvc.delete()
                .uri(ApiPaths.JOBS + "/" + id)
                .cookie(session)
                .with(xsrf())
                .exchange();
    }

    private boolean exists(UUID id) {
        return jdbc.sql("SELECT count(*) FROM processing_job WHERE id = ?")
                        .param(id)
                        .query(Integer.class)
                        .single()
                > 0;
    }
}
