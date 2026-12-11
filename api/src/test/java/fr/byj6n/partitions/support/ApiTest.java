package fr.byj6n.partitions.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.member.MemberIdentity;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * Test d'intégration de l'API : application complète, PostgreSQL réel (migrations Flyway), base
 * vidée avant chaque test. Un seul contexte est partagé par toutes les classes de test. Le serveur
 * HTTP réel sert aux vérifications de cookies, que MockMvc ne reproduit pas fidèlement avec
 * Spring Session.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import({TestcontainersConfiguration.class, TestBeans.class})
public abstract class ApiTest {

    public static final String SESSION_COOKIE = "SESSION";
    public static final String CSRF_COOKIE = "XSRF-TOKEN";
    public static final String CSRF_HEADER = "X-XSRF-TOKEN";
    public static final byte[] SCORE = "%PDF-1.4 partition scannée".getBytes(StandardCharsets.UTF_8);

    @Autowired
    protected MockMvcTester mvc;

    @Autowired
    protected Fixtures fixtures;

    @Autowired
    protected RecordingMailer mails;

    @Autowired
    protected MutableClock clock;

    @LocalServerPort
    private int port;

    @BeforeEach
    void resetState() {
        fixtures.clean();
        mails.reset();
        clock.startNextTest();
    }

    protected MvcTestResult requestMagicLink(String email) {
        return mvc.post()
                .uri(ApiPaths.MAGIC_LINK)
                .param("email", email)
                .with(xsrf())
                .exchange();
    }

    protected MvcTestResult logIn(String token) {
        return mvc.post().uri(ApiPaths.LOGIN).param("token", token).with(xsrf()).exchange();
    }

    /** Connexion réelle par lien magique ; l'e-mail du lien est retiré de la boîte d'envoi. */
    protected Cookie sessionFor(MemberIdentity member) {
        assertThat(requestMagicLink(member.email())).hasStatus(HttpStatus.ACCEPTED);
        MvcTestResult login = logIn(RecordingMailer.token(mails.take(member.email())));
        assertThat(login).hasStatusOk();
        return sessionOf(login);
    }

    /**
     * Double envoi du jeton CSRF, comme Angular : cookie {@code XSRF-TOKEN} et en-tête {@code
     * X-XSRF-TOKEN}. Surtout pas {@code SecurityMockMvcRequestPostProcessors.csrf()} : il remplace le
     * dépôt de jetons de la chaîne de sécurité partagée par un dépôt en session.
     */
    protected static RequestPostProcessor xsrf() {
        return request -> {
            String token = UUID.randomUUID().toString();
            Cookie[] existing = Objects.requireNonNullElseGet(request.getCookies(), () -> new Cookie[0]);
            Cookie[] cookies = Arrays.copyOf(existing, existing.length + 1);
            cookies[existing.length] = new Cookie(CSRF_COOKIE, token);
            request.setCookies(cookies);
            request.addHeader(CSRF_HEADER, token);
            return request;
        };
    }

    /** Requête GET sur le serveur réel, pour lire les en-têtes tels que le navigateur les reçoit. */
    protected HttpResponse<String> httpGet(String path) {
        try (HttpClient client = HttpClient.newHttpClient()) {
            HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .build();
            return client.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(exception);
        }
    }

    /** Dépose une partition comme le formulaire de l'interface. */
    protected MvcTestResult submit(Cookie session, byte[] content, Map<String, String> fields) {
        MockMvcTester.MockMultipartMvcRequestBuilder request = mvc.post()
                .uri(ApiPaths.JOBS)
                .multipart()
                .file(new MockMultipartFile("file", "marche.pdf", MediaType.APPLICATION_PDF_VALUE, content))
                .cookie(session)
                .with(xsrf());
        fields.forEach((name, value) -> request.param(name, value));
        return request.exchange();
    }

    /** Dépose une partition et renvoie l'identifiant du traitement créé. */
    protected UUID submitted(Cookie session, Map<String, String> fields) {
        MvcTestResult result = submit(session, SCORE, fields);
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return UUID.fromString(read(result, "$.id"));
    }

    /** Dépose une partition sans compte, depuis l'adresse IP donnée, comme le formulaire d'essai. */
    protected MvcTestResult submitPublic(String address, byte[] content, Map<String, String> fields) {
        MockMvcTester.MockMultipartMvcRequestBuilder request = mvc.post()
                .uri(ApiPaths.PUBLIC_JOBS)
                .multipart()
                .file(new MockMultipartFile("file", "marche.pdf", MediaType.APPLICATION_PDF_VALUE, content))
                .with(xsrf())
                .with(from(address));
        fields.forEach((name, value) -> request.param(name, value));
        return request.exchange();
    }

    /** Requête venue de cette adresse IP, que comptent les limites de débit. */
    protected static RequestPostProcessor from(String address) {
        return request -> {
            request.setRemoteAddr(address);
            return request;
        };
    }

    /** Publie au catalogue la partie issue d'un traitement réussi. */
    protected MvcTestResult publish(Cookie session, UUID job) {
        return mvc.post()
                .uri(ApiPaths.JOBS + "/" + job + "/publication")
                .cookie(session)
                .with(xsrf())
                .exchange();
    }

    /** Valeur JSONPath de la réponse, par exemple l'identifiant d'une ressource créée. */
    protected static <T> T read(MvcTestResult result, String path) {
        try {
            return JsonPath.read(result.getResponse().getContentAsString(StandardCharsets.UTF_8), path);
        } catch (UnsupportedEncodingException exception) {
            throw new IllegalStateException(exception);
        }
    }

    protected static Cookie sessionOf(MvcTestResult result) {
        return Objects.requireNonNull(result.getResponse().getCookie(SESSION_COOKIE), "cookie de session");
    }
}
