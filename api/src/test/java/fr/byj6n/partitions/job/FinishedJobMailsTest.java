package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.mail.Mail;
import fr.byj6n.partitions.support.ApiTest;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

class FinishedJobMailsTest extends ApiTest {

    private static final Map<String, String> NOTIFY = Map.of("notifyByEmail", "true");

    @Autowired
    private FinishedJobMails finished;

    @Autowired
    private JdbcClient jdbc;

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void le_membre_qui_l_a_demande_apprend_que_sa_partition_est_prete() {
        UUID id = submitted(lea, NOTIFY);
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea))
                .bodyJson()
                .extractingPath("$.notifyByEmail")
                .isEqualTo(true);
        fixtures.succeed(id);

        assertThat(finished.send()).isEqualTo(1);

        Mail mail = mails.single("lea@fanfare.test");
        assertThat(mail.subject()).isEqualTo("« Marche » est prête — Partitions de la BAZ");
        assertThat(mail.body())
                .startsWith("Bonjour lea,")
                .contains("Votre partition « Marche » (Trompette Sib 2) est prête.")
                .doesNotContain("à relire")
                .contains("Relisez-la, puis publiez-la au catalogue :")
                .contains("https://partitions.test/depots/" + id);
    }

    @Test
    void un_traitement_n_est_annonce_qu_une_fois() {
        fixtures.succeed(submitted(lea, NOTIFY));

        assertThat(finished.send()).isEqualTo(1);
        assertThat(finished.send()).isZero();
        assertThat(mails.sent()).hasSize(1);
    }

    @Test
    void sans_demande_ou_avant_la_fin_rien_n_est_envoye() {
        fixtures.succeed(submitted(lea, Map.of()));
        UUID pending = submitted(lea, NOTIFY);
        UUID running = submitted(lea, NOTIFY);
        fixtures.start(running);

        assertThat(finished.send()).isZero();

        fixtures.succeed(pending);
        assertThat(finished.send()).isEqualTo(1);
        assertThat(mails.sent()).hasSize(1);
    }

    @Test
    void chaque_partie_d_un_fichier_decoupe_est_annoncee_dans_un_seul_courriel() {
        UUID id = submitted(lea, NOTIFY);
        List<UUID> parts = fixtures.succeedParts(id, "Clarinette Sib 1", "Clarinette Sib 2");
        jdbc.sql("UPDATE processing_job SET result = jsonb_set(result, '{needs_review}', 'true') WHERE id = ?")
                .param(parts.get(1))
                .update();

        assertThat(finished.send()).isEqualTo(1);

        Mail mail = mails.single("lea@fanfare.test");
        assertThat(mail.subject()).isEqualTo("« Marche » : 2 parties prêtes — Partitions de la BAZ");
        assertThat(mail.body())
                .contains("""
                        Votre fichier « Marche » a été découpé en 2 parties :

                        - Clarinette Sib 1
                        - Clarinette Sib 2 (à relire)
                        """)
                .contains("Relisez-les, puis publiez-les au catalogue :")
                .contains("https://partitions.test/depots/" + id);
    }

    @Test
    void une_partie_a_relire_est_signalee() {
        UUID id = submitted(lea, NOTIFY);
        fixtures.succeed(id);
        jdbc.sql("UPDATE processing_job SET result = jsonb_set(result, '{needs_review}', 'true') WHERE id = ?")
                .param(id)
                .update();

        finished.send();

        assertThat(mails.single("lea@fanfare.test").body())
                .contains("La reconnaissance a signalé des passages à relire.");
    }

    @Test
    void un_echec_est_annonce_avec_son_explication() {
        UUID id = submitted(lea, NOTIFY);
        fixtures.fail(id, "Aucune portée n'a été détectée.");

        assertThat(finished.send()).isEqualTo(1);

        Mail mail = mails.single("lea@fanfare.test");
        assertThat(mail.subject()).isEqualTo("Échec du traitement de « marche.pdf » — Partitions de la BAZ");
        assertThat(mail.body())
                .contains("Le traitement de « marche.pdf » n'a pas abouti :")
                .contains("Aucune portée n'a été détectée.")
                .contains("https://partitions.test/depots/" + id);
    }

    @Test
    void un_essai_sans_compte_ne_peut_pas_demander_de_courriel() {
        assertThat(submitPublic("203.0.113.7", SCORE, NOTIFY)).hasStatus2xxSuccessful();
        jdbc.sql("UPDATE processing_job SET status = 'FAILED', finished_at = now()")
                .update();

        assertThat(finished.send()).isZero();
    }
}
