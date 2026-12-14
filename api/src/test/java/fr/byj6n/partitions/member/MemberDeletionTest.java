package fr.byj6n.partitions.member;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.mail.Mail;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.RecordingMailer;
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

class MemberDeletionTest extends ApiTest {

    private static final String LEA = "lea@baz.test";

    @Autowired
    private JdbcClient jdbc;

    private MemberIdentity chef;
    private MemberIdentity lea;
    private Cookie admin;

    @BeforeEach
    void createMembers() {
        chef = fixtures.admin("chef@baz.test");
        lea = fixtures.musician(LEA);
        admin = sessionFor(chef);
    }

    @Test
    void le_membre_supprime_est_prevenu_par_e_mail_et_perd_l_acces() {
        Cookie musician = sessionFor(lea);
        requestMagicLink(LEA);
        String pendingToken = RecordingMailer.token(mails.take(LEA));

        assertThat(delete(admin, lea)).hasStatus(HttpStatus.NO_CONTENT);

        Mail mail = mails.take(LEA);
        assertThat(mail.subject()).isEqualTo("Votre compte a été supprimé — Partitions de la BAZ");
        assertThat(mail.body()).startsWith("Bonjour lea,").contains("chef a supprimé votre compte");
        assertThat(mvc.get().uri(ApiPaths.MEMBERS).cookie(admin))
                .bodyJson()
                .extractingPath("$[*].email")
                .asArray()
                .containsExactly("chef@baz.test");
        assertThat(mvc.get().uri(ApiPaths.ME).cookie(musician)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(logIn(pendingToken)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(requestMagicLink(LEA)).hasStatus(HttpStatus.ACCEPTED);
        assertThat(mails.sent()).isEmpty();
    }

    @Test
    void ses_depots_ses_parties_publiees_et_ses_invitations_passent_a_l_administrateur() {
        MemberIdentity sophie = fixtures.admin("sophie@baz.test");
        Cookie session = sessionFor(sophie);
        UUID published = submitted(session, Map.of());
        fixtures.succeed(published);
        assertThat(publish(session, published)).hasStatus(HttpStatus.CREATED);
        submitted(session, Map.of());
        assertThat(invite(session, "paul@baz.test")).hasStatus(HttpStatus.CREATED);

        assertThat(delete(admin, sophie)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(mvc.get().uri(ApiPaths.JOBS).cookie(admin))
                .bodyJson()
                .extractingPath("$[*].submitterName")
                .asArray()
                .containsExactly("chef", "chef");
        assertThat(mvc.get().uri(ApiPaths.PIECES).cookie(admin))
                .bodyJson()
                .extractingPath("$[*].partCount")
                .asArray()
                .containsExactly(1);
        assertThat(jdbc.sql("SELECT created_by FROM piece UNION SELECT created_by FROM part")
                        .query(UUID.class)
                        .list())
                .containsExactly(chef.id());
        assertThat(mvc.get().uri(ApiPaths.INVITATIONS).cookie(admin))
                .bodyJson()
                .extractingPath("$[*].email")
                .asArray()
                .containsExactly("paul@baz.test");
        assertThat(jdbc.sql("SELECT invited_by FROM invitation")
                        .query(UUID.class)
                        .list())
                .containsExactly(chef.id());
    }

    @Test
    void une_personne_supprimee_peut_etre_invitee_de_nouveau() {
        delete(admin, lea);

        assertThat(invite(admin, LEA)).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void un_administrateur_ne_supprime_pas_son_propre_compte() {
        assertThat(delete(admin, chef))
                .hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(MemberService.SELF_DELETE);
        assertThat(mails.sent()).isEmpty();
    }

    @Test
    void un_musicien_ne_supprime_aucun_compte() {
        assertThat(delete(sessionFor(lea), chef)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(mvc.get().uri(ApiPaths.ME).cookie(admin)).hasStatusOk();
    }

    @Test
    void un_membre_inconnu_est_introuvable() {
        MemberIdentity ghost = new MemberIdentity(UUID.randomUUID(), "x@y.z", "X", Role.MUSICIAN);

        assertThat(delete(admin, ghost)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mails.sent()).isEmpty();
    }

    private MvcTestResult delete(Cookie session, MemberIdentity member) {
        return mvc.delete()
                .uri(ApiPaths.MEMBERS + "/" + member.id())
                .cookie(session)
                .with(xsrf())
                .exchange();
    }

    private MvcTestResult invite(Cookie session, String email) {
        MvcTestResult result = mvc.post()
                .uri(ApiPaths.INVITATIONS)
                .cookie(session)
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"%s\"}".formatted(email))
                .exchange();
        mails.reset(); // seul l'e-mail de suppression intéresse ces tests
        return result;
    }
}
