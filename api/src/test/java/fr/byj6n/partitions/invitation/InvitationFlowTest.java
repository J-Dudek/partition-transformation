package fr.byj6n.partitions.invitation;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.mail.Mail;
import fr.byj6n.partitions.member.MemberService;
import fr.byj6n.partitions.security.SecretToken;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.RecordingMailer;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class InvitationFlowTest extends ApiTest {

    private static final String GUEST = "paul@fanfare.test";

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private InvitationService invitations;

    private Cookie admin;

    @BeforeEach
    void signInAdmin() {
        admin = sessionFor(fixtures.admin("chef@fanfare.test"));
    }

    @Test
    void l_invite_recoit_un_lien_valable_sept_jours() {
        assertThat(invite(GUEST, null))
                .hasStatus(HttpStatus.CREATED)
                .bodyJson()
                .extractingPath("$.role")
                .isEqualTo("MUSICIAN");

        Mail mail = mails.single(GUEST);
        assertThat(mail.subject()).isEqualTo("chef vous invite sur Partitions de la BAZ");
        assertThat(mail.body()).contains("https://partitions.test/invitation?token=");
        assertThat(mvc.get().uri(ApiPaths.INVITATIONS).cookie(admin))
                .bodyJson()
                .extractingPath("$[*].email")
                .asArray()
                .containsExactly(GUEST);
    }

    @Test
    void seule_l_empreinte_du_jeton_d_invitation_est_stockee() {
        invite(GUEST, null);
        String token = RecordingMailer.token(mails.single(GUEST));

        byte[] stored = jdbc.sql("SELECT token_hash FROM invitation")
                .query(byte[].class)
                .single();

        assertThat(stored).isEqualTo(SecretToken.hash(token));
    }

    @Test
    void l_invite_cree_son_compte_et_se_retrouve_connecte() {
        invite(GUEST, null);
        String token = RecordingMailer.token(mails.single(GUEST));

        assertThat(mvc.get().uri(ApiPaths.INVITATION_PREVIEW).param("token", token))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.email")
                .isEqualTo(GUEST);
        MvcTestResult accepted = accept(token, "  Paul  ");

        assertThat(accepted)
                .hasStatus(HttpStatus.CREATED)
                .bodyJson()
                .extractingPath("$.displayName")
                .isEqualTo("Paul");
        assertThat(mvc.get().uri(ApiPaths.ME).cookie(sessionOf(accepted)))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.email")
                .isEqualTo(GUEST);
        assertThat(mvc.get().uri(ApiPaths.INVITATIONS).cookie(admin)).bodyJson().isEqualTo("[]");
    }

    @Test
    void une_invitation_ne_sert_qu_une_fois() {
        invite(GUEST, null);
        String token = RecordingMailer.token(mails.single(GUEST));
        accept(token, "Paul");

        assertThat(accept(token, "Usurpateur"))
                .hasStatus(HttpStatus.GONE)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(InvitationService.INVALID);
    }

    @Test
    void une_invitation_expiree_est_refusee() {
        invite(GUEST, null);
        String token = RecordingMailer.token(mails.single(GUEST));
        clock.advance(Duration.ofDays(7));

        assertThat(mvc.get().uri(ApiPaths.INVITATION_PREVIEW).param("token", token))
                .hasStatus(HttpStatus.GONE);
        assertThat(accept(token, "Paul")).hasStatus(HttpStatus.GONE);
        assertThat(mvc.get().uri(ApiPaths.INVITATIONS).cookie(admin)).bodyJson().isEqualTo("[]");
    }

    @Test
    void les_invitations_expirees_sont_purgees_mais_pas_les_acceptees() {
        invite(GUEST, null);
        accept(RecordingMailer.token(mails.take(GUEST)), "Paul");
        invite("lou@fanfare.test", null);
        clock.advance(Duration.ofDays(7));
        invite("max@fanfare.test", null);

        invitations.purgeExpired();

        assertThat(jdbc.sql("SELECT email FROM invitation ORDER BY email")
                        .query(String.class)
                        .list())
                .containsExactly("max@fanfare.test", GUEST);
    }

    @Test
    void une_nouvelle_invitation_remplace_la_precedente() {
        invite(GUEST, null);
        String first = RecordingMailer.token(mails.take(GUEST));
        invite(GUEST, "ADMIN");
        String second = RecordingMailer.token(mails.take(GUEST));

        assertThat(accept(first, "Paul")).hasStatus(HttpStatus.GONE);
        assertThat(accept(second, "Paul")).bodyJson().extractingPath("$.role").isEqualTo("ADMIN");
    }

    @Test
    void un_membre_existant_ne_peut_pas_etre_invite() {
        fixtures.musician(GUEST);

        assertThat(invite("PAUL@fanfare.test", null))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(MemberService.ALREADY_MEMBER);
        assertThat(mails.sent()).isEmpty();
    }

    @Test
    void si_l_e_mail_ne_part_pas_aucune_invitation_n_est_creee() {
        mails.failNext();

        assertThat(invite(GUEST, null))
                .hasStatus(HttpStatus.BAD_GATEWAY)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(InvitationService.MAIL_FAILED);
        assertThat(mvc.get().uri(ApiPaths.INVITATIONS).cookie(admin)).bodyJson().isEqualTo("[]");
    }

    @Test
    void une_invitation_retiree_n_est_plus_valable() {
        String id = read(invite(GUEST, null), "$.id");
        String token = RecordingMailer.token(mails.single(GUEST));

        assertThat(mvc.delete()
                        .uri(ApiPaths.INVITATIONS + "/" + id)
                        .cookie(admin)
                        .with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(accept(token, "Paul")).hasStatus(HttpStatus.GONE);
    }

    @Test
    void une_adresse_invalide_est_signalee_champ_par_champ() {
        assertThat(invite("pas-une-adresse", null))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.errors.email")
                .asString()
                .isNotBlank();
    }

    @Test
    void le_nom_affiche_est_obligatoire() {
        invite(GUEST, null);

        assertThat(accept(RecordingMailer.token(mails.single(GUEST)), " "))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.errors.displayName")
                .asString()
                .isNotBlank();
    }

    @Test
    void seul_un_administrateur_peut_inviter() {
        Cookie musician = sessionFor(fixtures.musician("lea@fanfare.test"));

        assertThat(mvc.post()
                        .uri(ApiPaths.INVITATIONS)
                        .cookie(musician)
                        .with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\": \"" + GUEST + "\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
        assertThat(mails.sent()).isEmpty();
    }

    private MvcTestResult invite(String email, String role) {
        String body = role == null
                ? "{\"email\": \"%s\"}".formatted(email)
                : "{\"email\": \"%s\", \"role\": \"%s\"}".formatted(email, role);
        return mvc.post()
                .uri(ApiPaths.INVITATIONS)
                .cookie(admin)
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private MvcTestResult accept(String token, String displayName) {
        return mvc.post()
                .uri(ApiPaths.INVITATION_ACCEPT)
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\": \"%s\", \"displayName\": \"%s\"}".formatted(token, displayName))
                .exchange();
    }
}
