package fr.byj6n.partitions.security;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.mail.Mail;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.RecordingMailer;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class MagicLinkLoginTest extends ApiTest {

    private static final String EMAIL = "lea@fanfare.test";

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private ExpiredTokenPurge purge;

    @Test
    void un_membre_recoit_un_lien_de_connexion_valable_quinze_minutes() {
        fixtures.musician(EMAIL);

        assertThat(requestMagicLink("  Lea@Fanfare.TEST ")).hasStatus(HttpStatus.ACCEPTED);

        Mail mail = mails.single(EMAIL);
        assertThat(mail.subject()).contains("lien de connexion");
        assertThat(mail.body())
                .contains("https://partitions.test/connexion?token=")
                .contains("15 minutes");
    }

    @Test
    void seule_l_empreinte_du_jeton_est_stockee() {
        fixtures.musician(EMAIL);
        requestMagicLink(EMAIL);
        String token = RecordingMailer.token(mails.single(EMAIL));

        List<byte[]> hashes = jdbc.sql("SELECT token_hash FROM one_time_token")
                .query(byte[].class)
                .list();

        assertThat(hashes).singleElement().isEqualTo(SecretToken.hash(token));
        assertThat(jdbc.sql("SELECT count(*) FROM one_time_token WHERE token_hash = convert_to(?, 'UTF8')")
                        .param(token)
                        .query(Long.class)
                        .single())
                .as("jeton en clair")
                .isZero();
    }

    @Test
    void une_adresse_inconnue_recoit_la_meme_reponse_sans_e_mail_ni_jeton_en_base() {
        assertThat(requestMagicLink("inconnu@fanfare.test")).hasStatus(HttpStatus.ACCEPTED);

        assertThat(mails.sent()).isEmpty();
        assertThat(storedTokens()).isZero();
    }

    @Test
    void les_jetons_expires_sont_purges() {
        fixtures.musician(EMAIL);
        fixtures.musician("paul@fanfare.test");
        requestMagicLink(EMAIL);
        clock.advance(Duration.ofMinutes(10));
        requestMagicLink("paul@fanfare.test");
        clock.advance(Duration.ofMinutes(5));

        purge.purge();

        assertThat(jdbc.sql("SELECT username FROM one_time_token")
                        .query(String.class)
                        .list())
                .containsExactly("paul@fanfare.test");
    }

    @Test
    void une_demande_sans_adresse_est_refusee() {
        assertThat(requestMagicLink(" "))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(MagicLinkController.MISSING_EMAIL);
    }

    @Test
    void le_lien_ouvre_une_session() {
        fixtures.musician(EMAIL);
        requestMagicLink(EMAIL);

        MvcTestResult login = logIn(RecordingMailer.token(mails.single(EMAIL)));

        assertThat(login).hasStatusOk().bodyJson().extractingPath("$.email").isEqualTo(EMAIL);
        assertThat(login).bodyJson().extractingPath("$.lastLoginAt").isNotNull();
        assertThat(mvc.get().uri(ApiPaths.ME).cookie(sessionOf(login)))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.role")
                .isEqualTo("MUSICIAN");
    }

    @Test
    void le_lien_ne_sert_qu_une_fois() {
        fixtures.musician(EMAIL);
        requestMagicLink(EMAIL);
        String token = RecordingMailer.token(mails.single(EMAIL));
        logIn(token);

        assertThat(logIn(token))
                .hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(LoginResponses.LINK_EXPIRED);
    }

    @Test
    void un_lien_expire_est_refuse() {
        fixtures.musician(EMAIL);
        requestMagicLink(EMAIL);
        clock.advance(Duration.ofMinutes(16));

        assertThat(logIn(RecordingMailer.token(mails.single(EMAIL)))).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void un_jeton_invente_est_refuse() {
        assertThat(logIn(SecretToken.generate().value())).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void les_demandes_repetees_sont_limitees() {
        fixtures.musician(EMAIL);
        for (int request = 0; request < 5; request++) {
            assertThat(requestMagicLink(EMAIL)).hasStatus(HttpStatus.ACCEPTED);
        }

        assertThat(requestMagicLink(EMAIL))
                .hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(RateLimitFilter.TOO_MANY_MAGIC_LINKS);
        clock.advance(Duration.ofMinutes(15));
        assertThat(requestMagicLink(EMAIL)).hasStatus(HttpStatus.ACCEPTED);
    }

    @Test
    void le_cookie_de_session_est_protege_et_dure_trente_jours() {
        fixtures.musician(EMAIL);
        requestMagicLink(EMAIL);

        Cookie session = sessionOf(logIn(RecordingMailer.token(mails.single(EMAIL))));

        assertThat(session.isHttpOnly()).isTrue();
        assertThat(session.getAttribute("SameSite")).isEqualTo("Lax");
        assertThat(session.getMaxAge()).isEqualTo((int) Duration.ofDays(30).toSeconds());
    }

    @Test
    void une_meme_adresse_ip_peut_servir_a_tout_l_orchestre() {
        for (int musician = 0; musician < 30; musician++) {
            assertThat(requestMagicLink("musicien" + musician + "@fanfare.test"))
                    .hasStatus(HttpStatus.ACCEPTED);
        }

        assertThat(requestMagicLink("de-trop@fanfare.test")).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
    }

    @Test
    void la_deconnexion_ferme_la_session() {
        fixtures.musician(EMAIL);
        requestMagicLink(EMAIL);
        Cookie session = sessionOf(logIn(RecordingMailer.token(mails.single(EMAIL))));

        assertThat(mvc.post().uri(ApiPaths.LOGOUT).cookie(session).with(xsrf())).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(mvc.get().uri(ApiPaths.ME).cookie(session)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void sans_session_l_api_repond_401_en_json() {
        assertThat(mvc.get().uri(ApiPaths.PIECES))
                .hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(LoginResponses.LOGIN_REQUIRED);
    }

    @Test
    void une_requete_sans_jeton_csrf_est_refusee() {
        assertThat(mvc.post().uri(ApiPaths.MAGIC_LINK).param("email", EMAIL))
                .hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(LoginResponses.PAGE_EXPIRED);
    }

    @Test
    void l_interface_recoit_le_jeton_csrf_dans_un_cookie_sans_ouvrir_de_session() {
        List<String> cookies = httpGet(ApiPaths.ME).headers().allValues(HttpHeaders.SET_COOKIE);

        assertThat(cookies).anyMatch(cookie -> cookie.startsWith("XSRF-TOKEN="));
        assertThat(cookies).noneMatch(cookie -> cookie.startsWith(SESSION_COOKIE + "="));
    }

    private long storedTokens() {
        return jdbc.sql("SELECT count(*) FROM one_time_token").query(Long.class).single();
    }
}
