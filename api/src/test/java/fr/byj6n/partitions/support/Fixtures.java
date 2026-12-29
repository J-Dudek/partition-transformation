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
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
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
    /** Pages de l'original d'une partie traitée, autant que l'exemple du contrat en compte. */
    public static final int ORIGINAL_PAGES = 2;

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
                TRUNCATE programme_piece, programme, part, piece, processing_job, invitation, one_time_token, member,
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
        jdbc.sql("""
                UPDATE processing_job
                   SET status = 'SUCCEEDED', attempts = 1, finished_at = :finished,
                       portrait_pdf_path = :portrait, landscape_pdf_path = :landscape,
                       musicxml_path = :musicxml, result = CAST(:result AS jsonb)
                 WHERE id = :id
                """).params(outputs(jobId, metadata)).param("id", jobId).update();
    }

    /**
     * Termine comme le worker le traitement d'un fichier qui enchaîne plusieurs parties : la
     * première dans ce traitement, chacune des suivantes dans un nouveau traitement réussi du même
     * fichier ({@code _ADD_PART} dans worker/jobs/postgres.py).
     *
     * @param labels libellé de chaque partie, dans l'ordre du fichier
     * @return le traitement de chaque partie, dans le même ordre
     */
    public List<UUID> succeedParts(UUID jobId, String... labels) {
        List<UUID> parts = new ArrayList<>();
        for (int number = 1; number <= labels.length; number++) {
            String label = labels[number - 1];
            Consumer<ObjectNode> labelled = metadata -> metadata.put("part_label", label);
            if (number == 1) {
                succeed(jobId, labelled);
                parts.add(jobId);
            } else {
                parts.add(addPart(jobId, number, labelled));
            }
        }
        return parts;
    }

    private UUID addPart(UUID jobId, int number, Consumer<ObjectNode> metadata) {
        UUID part = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO processing_job
                       (id, part_number, status, source_path, original_filename, title, instrument,
                        pupitre, target_instrument, octave_shift, submitted_by, attempts, created_at,
                        finished_at, portrait_pdf_path, landscape_pdf_path, musicxml_path, result)
                SELECT :part, :number, 'SUCCEEDED', source_path, original_filename, title, instrument,
                       pupitre, target_instrument, octave_shift, submitted_by, attempts, created_at,
                       :finished, :portrait, :landscape, :musicxml, CAST(:result AS jsonb)
                  FROM processing_job
                 WHERE id = :id
                """)
                .params(outputs(part, metadata))
                .param("part", part)
                .param("number", number)
                .param("id", jobId)
                .update();
        return part;
    }

    /** Range sur le volume les fichiers d'une partie traitée ; renvoie les colonnes qui les décrivent. */
    private Map<String, Object> outputs(UUID jobId, Consumer<ObjectNode> metadata) {
        String folder = "results/" + jobId;
        write(folder + "/partie-portrait.pdf", PORTRAIT_PDF);
        write(folder + "/partie-landscape.pdf", LANDSCAPE_PDF);
        write(folder + "/partie.musicxml", MUSICXML.getBytes(StandardCharsets.UTF_8));
        for (int page = 1; page <= ORIGINAL_PAGES; page++) {
            write(folder + "/original-" + page + ".jpg", originalPage(jobId, page));
        }
        ObjectNode result = contractExample();
        metadata.accept((ObjectNode) result.get("metadata"));
        return Map.of(
                "portrait", folder + "/partie-portrait.pdf",
                "landscape", folder + "/partie-landscape.pdf",
                "musicxml", folder + "/partie.musicxml",
                "result", json.writeValueAsString(result),
                "finished", now());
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

    /** Contenu de la page {@code page} de l'original d'une partie, rangée par le worker. */
    public static byte[] originalPage(UUID jobId, int page) {
        return ("JPEG de " + jobId + ", page " + page + " de l'original").getBytes(StandardCharsets.UTF_8);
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
