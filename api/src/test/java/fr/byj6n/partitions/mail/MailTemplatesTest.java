package fr.byj6n.partitions.mail;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.support.TestProperties;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class MailTemplatesTest {

    private final MailTemplates templates = new MailTemplates(TestProperties.defaults());

    @Test
    void le_lien_de_connexion_mene_a_la_page_de_connexion() {
        Mail mail = templates.magicLink("lea@fanfare.test", "Léa", "jeton-123");

        assertThat(mail.to()).isEqualTo("lea@fanfare.test");
        assertThat(mail.subject()).isEqualTo("Votre lien de connexion — Partitions de la BAZ");
        assertThat(mail.body())
                .startsWith("Bonjour Léa,")
                .contains("https://partitions.test/connexion?token=jeton-123")
                .contains("valable 15 minutes");
    }

    @Test
    void l_invitation_donne_sa_date_limite_en_francais_a_l_heure_de_paris() {
        Mail mail =
                templates.invitation("paul@fanfare.test", "Chef", "jeton-456", Instant.parse("2027-01-10T23:30:00Z"));

        assertThat(mail.subject()).isEqualTo("Chef vous invite sur Partitions de la BAZ");
        assertThat(mail.body())
                .contains("https://partitions.test/invitation?token=jeton-456")
                .contains("valable jusqu'au lundi 11 janvier 2027");
    }

    @Test
    void la_suppression_du_compte_dit_qui_l_a_faite_et_comment_revenir() {
        Mail mail = templates.accountDeleted("lea@baz.test", "Léa", "Camille");

        assertThat(mail.to()).isEqualTo("lea@baz.test");
        assertThat(mail.subject()).isEqualTo("Votre compte a été supprimé — Partitions de la BAZ");
        assertThat(mail.body())
                .startsWith("Bonjour Léa,")
                .contains("Camille a supprimé votre compte sur Partitions de la BAZ")
                .contains("restent à l'orchestre")
                .contains("demandez une nouvelle invitation à Camille");
    }

    @ParameterizedTest
    @CsvSource({"PT1M, 1 minute", "PT15M, 15 minutes", "PT1H, 1 heure", "PT2H, 2 heures", "PT90M, 90 minutes"})
    void une_duree_s_ecrit_en_toutes_lettres(Duration duration, String text) {
        assertThat(MailTemplates.describe(duration)).isEqualTo(text);
    }
}
