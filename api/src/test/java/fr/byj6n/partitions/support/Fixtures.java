package fr.byj6n.partitions.support;

import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.MemberService;
import fr.byj6n.partitions.member.Role;
import fr.byj6n.partitions.security.SecretToken;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.UUID;
import java.util.function.Consumer;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.util.FileSystemUtils;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Données de test : membres, et traitements menés à terme comme le ferait le worker. */
@Component
public class Fixtures {

    public static final String CONTRACT_EXAMPLE = "contracts/job-result.example.json";
    public static final byte[] PORTRAIT_PDF = "%PDF-1.7 partie gravée en vertical".getBytes(StandardCharsets.UTF_8);
    public static final byte[] LANDSCAPE_PDF = "%PDF-1.7 partie gravée en horizontal".getBytes(StandardCharsets.UTF_8);
    public static final String MUSICXML = "<?xml version=\"1.0\"?><score-partwise/>";

    private final JdbcClient jdbc;
    private final MemberService members;
    private final JsonMapper json;
    private final Path storageRoot;
    private final Clock clock;

    Fixtures(JdbcClient jdbc, MemberService members, JsonMapper json, AppProperties properties, Clock clock) {
        this.jdbc = jdbc;
        this.members = members;
        this.json = json;
        this.storageRoot = properties.storageRoot();
        this.clock = clock;
    }

    /** Base et volume vides, comme au premier démarrage. */
    public void clean() {
        FileSystemUtils.deleteRecursively(storageRoot.toFile());
        jdbc.sql("""
                TRUNCATE part, piece, processing_job, invitation, one_time_token, member,
                         spring_session_attributes, spring_session CASCADE
                """).update();
    }

    public MemberIdentity musician(String email) {
        return member(email, Role.MUSICIAN);
    }

    public MemberIdentity admin(String email) {
        return member(email, Role.ADMIN);
    }

    private MemberIdentity member(String email, Role role) {
        return members.create(email, email.substring(0, email.indexOf('@')), role);
    }

    public Path storage(String relative) {
        return storageRoot.resolve(relative);
    }

    /** Termine un traitement comme le worker : fichiers sur le volume et résultat du contrat. */
    public void succeed(UUID jobId) {
        succeed(jobId, metadata -> {});
    }

    /** @param metadata modifie la partie {@code metadata} du résultat d'exemple (clés snake_case) */
    public void succeed(UUID jobId, Consumer<ObjectNode> metadata) {
        String folder = "results/" + jobId;
        write(folder + "/partie-portrait.pdf", PORTRAIT_PDF);
        write(folder + "/partie-landscape.pdf", LANDSCAPE_PDF);
        write(folder + "/partie.musicxml", MUSICXML.getBytes(StandardCharsets.UTF_8));
        ObjectNode result = contractExample();
        metadata.accept((ObjectNode) result.get("metadata"));
        jdbc.sql("""
                UPDATE processing_job
                   SET status = 'SUCCEEDED', attempts = 1, finished_at = :finished,
                       portrait_pdf_path = :portrait, landscape_pdf_path = :landscape,
                       musicxml_path = :musicxml, result = CAST(:result AS jsonb)
                 WHERE id = :id
                """)
                .param("portrait", folder + "/partie-portrait.pdf")
                .param("landscape", folder + "/partie-landscape.pdf")
                .param("musicxml", folder + "/partie.musicxml")
                .param("result", json.writeValueAsString(result))
                .param("finished", now())
                .param("id", jobId)
                .update();
    }

    /** Traitement d'un essai sans compte, retrouvé par son jeton secret. */
    public UUID trialId(String token) {
        return jdbc.sql("SELECT id FROM processing_job WHERE public_token_hash = ?")
                .param(SecretToken.hash(token))
                .query(UUID.class)
                .single();
    }

    /** Traitement réclamé par un worker, comme {@code _CLAIM} dans worker/jobs/postgres.py. */
    public void start(UUID jobId) {
        jdbc.sql("""
                UPDATE processing_job
                   SET status = 'RUNNING', attempts = 1, started_at = now(),
                       locked_by = 'worker-test', locked_until = now() + interval '1 hour'
                 WHERE id = ?
                """).param(jobId).update();
    }

    public void fail(UUID jobId, String message) {
        jdbc.sql("UPDATE processing_job SET status = 'FAILED', finished_at = ?, error_message = ? WHERE id = ?")
                .params(now(), message, jobId)
                .update();
    }

    /**
     * Fin de traitement à l'heure de l'horloge des tests, et non de PostgreSQL : la conservation des
     * essais sans compte se compte sur cette horloge.
     */
    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(), clock.getZone());
    }

    public ObjectNode contractExample() {
        try (var input = new ClassPathResource(CONTRACT_EXAMPLE).getInputStream()) {
            return (ObjectNode) json.readTree(input);
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }

    private void write(String relative, byte[] content) {
        try {
            Path path = storage(relative);
            Files.createDirectories(path.getParent());
            Files.write(path, content);
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }
}
