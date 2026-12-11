package fr.byj6n.partitions.member;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.RecordingMailer;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class MemberAdministrationTest extends ApiTest {

    private static final String MUSICIAN = "lea@fanfare.test";

    private MemberIdentity chef;
    private MemberIdentity lea;
    private Cookie admin;

    @BeforeEach
    void createMembers() {
        chef = fixtures.admin("chef@fanfare.test");
        lea = fixtures.musician(MUSICIAN);
        admin = sessionFor(chef);
    }

    @Test
    void l_administrateur_voit_les_membres() {
        assertThat(mvc.get().uri(ApiPaths.MEMBERS).cookie(admin))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$[*].email")
                .asArray()
                .containsExactlyInAnyOrder("chef@fanfare.test", MUSICIAN);
    }

    @Test
    void un_musicien_n_administre_pas_les_membres() {
        Cookie musician = sessionFor(lea);

        assertThat(mvc.get().uri(ApiPaths.MEMBERS).cookie(musician)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(update(musician, chef, "{\"active\": false}"))
                .hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo("Cette action est réservée aux administrateurs.");
    }

    @Test
    void changer_le_role_ferme_les_sessions_du_membre() {
        Cookie musician = sessionFor(lea);

        assertThat(update(admin, lea, "{\"role\": \"ADMIN\"}"))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.role")
                .isEqualTo("ADMIN");

        assertThat(mvc.get().uri(ApiPaths.ME).cookie(musician)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri(ApiPaths.MEMBERS).cookie(sessionFor(lea))).hasStatusOk();
    }

    @Test
    void un_membre_desactive_perd_l_acces_et_ne_recoit_plus_de_lien() {
        Cookie musician = sessionFor(lea);
        requestMagicLink(MUSICIAN);
        String pendingToken = RecordingMailer.token(mails.take(MUSICIAN));

        assertThat(update(admin, lea, "{\"active\": false}"))
                .bodyJson()
                .extractingPath("$.active")
                .isEqualTo(false);

        assertThat(mvc.get().uri(ApiPaths.ME).cookie(musician)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(logIn(pendingToken)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(requestMagicLink(MUSICIAN)).hasStatus(HttpStatus.ACCEPTED);
        assertThat(mails.sent()).isEmpty();
    }

    @Test
    void un_membre_reactive_peut_se_reconnecter() {
        update(admin, lea, "{\"active\": false}");
        update(admin, lea, "{\"active\": true}");

        assertThat(mvc.get().uri(ApiPaths.ME).cookie(sessionFor(lea))).hasStatusOk();
    }

    @Test
    void une_modification_sans_changement_garde_les_sessions() {
        Cookie musician = sessionFor(lea);

        update(admin, lea, "{\"role\": \"MUSICIAN\", \"active\": true}");

        assertThat(mvc.get().uri(ApiPaths.ME).cookie(musician)).hasStatusOk();
    }

    @Test
    void un_administrateur_ne_modifie_pas_son_propre_compte() {
        assertThat(update(admin, chef, "{\"role\": \"MUSICIAN\"}"))
                .hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(MemberService.SELF_UPDATE);
    }

    @Test
    void un_membre_inconnu_est_introuvable() {
        MemberIdentity ghost = new MemberIdentity(UUID.randomUUID(), "x@y.z", "X", Role.MUSICIAN);

        assertThat(update(admin, ghost, "{\"active\": false}")).hasStatus(HttpStatus.NOT_FOUND);
    }

    private MvcTestResult update(Cookie session, MemberIdentity member, String body) {
        return mvc.patch()
                .uri(ApiPaths.MEMBERS + "/" + member.id())
                .cookie(session)
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }
}
