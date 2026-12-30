package fr.byj6n.partitions.job;

import fr.byj6n.partitions.common.AssignedIdEntity;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.Role;
import fr.byj6n.partitions.storage.FileKind;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.jspecify.annotations.Nullable;

/**
 * Traitement d'un dépôt, par un membre ou lors d'un essai sans compte (V6__essai_public.sql), ou
 * d'une partie d'un fichier qui en enchaîne plusieurs (V8__decoupage_en_parties.sql). L'API
 * ne fait qu'insérer la ligne, la remettre en file pour une regravure (V7__regravure.sql), ou la
 * supprimer ; le worker la réclame et la fait évoluer (voir V1__file_des_traitements.sql) : l'entité
 * est donc immuable, et l'API n'écrit des colonnes du worker que l'en-tête corrigé par le musicien
 * ({@code result.metadata}), en remettant la partie en file.
 */
@Entity
@Immutable
@Table(name = "processing_job")
public class ProcessingJob extends AssignedIdEntity {

    @Enumerated(EnumType.STRING)
    private JobStatus status;

    @Enumerated(EnumType.STRING)
    private JobKind kind;

    private String sourcePath;

    /**
     * Rang de la partie dans le fichier déposé : le dépôt est la première, le worker range chacune
     * des suivantes dans un nouveau traitement du même fichier.
     */
    @JdbcTypeCode(SqlTypes.SMALLINT)
    private int partNumber;

    private @Nullable String originalFilename;

    private @Nullable String title;

    private @Nullable String composer;

    private @Nullable String arranger;

    private @Nullable String instrument;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    private @Nullable Integer pupitre;

    private @Nullable String targetInstrument;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    private int octaveShift;

    /** Membre qui a déposé, ou rien pour un essai public. */
    private @Nullable UUID submittedBy;

    /** Le membre qui dépose veut un courriel à la fin du traitement (V9__courriel_de_fin_de_traitement.sql). */
    private boolean notifyByEmail;

    /** Empreinte du jeton secret d'un essai public ; rien pour le dépôt d'un membre. */
    private byte @Nullable [] publicTokenHash;

    private Instant createdAt;

    @Column(insertable = false)
    private @Nullable Instant finishedAt;

    @Column(insertable = false)
    private @Nullable String portraitPdfPath;

    @Column(insertable = false)
    private @Nullable String landscapePdfPath;

    @Column(insertable = false)
    private @Nullable String musicxmlPath;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(insertable = false)
    private @Nullable String result;

    @Column(insertable = false)
    private @Nullable String errorMessage;

    protected ProcessingJob() {}

    private ProcessingJob(
            UUID id,
            String sourcePath,
            @Nullable String originalFilename,
            JobRequest request,
            @Nullable UUID submittedBy,
            boolean notifyByEmail,
            byte @Nullable [] publicTokenHash,
            Instant createdAt) {
        super(id);
        this.status = JobStatus.PENDING;
        this.kind = JobKind.PROCESS;
        this.sourcePath = sourcePath;
        this.partNumber = 1;
        this.originalFilename = originalFilename;
        this.title = request.title();
        this.composer = request.composer();
        this.arranger = request.arranger();
        this.instrument = request.instrument();
        this.pupitre = request.pupitre();
        this.targetInstrument = request.targetInstrument();
        this.octaveShift = request.octaveShift();
        this.submittedBy = submittedBy;
        this.notifyByEmail = notifyByEmail;
        this.publicTokenHash = publicTokenHash;
        this.createdAt = createdAt;
    }

    /** Dépôt d'un membre, qui peut demander un courriel à la fin du traitement. */
    static ProcessingJob submitted(
            UUID id,
            String sourcePath,
            @Nullable String originalFilename,
            JobRequest request,
            UUID member,
            boolean notifyByEmail,
            Instant at) {
        return new ProcessingJob(id, sourcePath, originalFilename, request, member, notifyByEmail, null, at);
    }

    /** Essai sans compte, retrouvé par l'empreinte de son jeton secret. */
    static ProcessingJob trial(
            UUID id,
            String sourcePath,
            @Nullable String originalFilename,
            JobRequest request,
            byte[] tokenHash,
            Instant at) {
        return new ProcessingJob(id, sourcePath, originalFilename, request, null, false, tokenHash.clone(), at);
    }

    public JobStatus getStatus() {
        return status;
    }

    public JobRequest getRequest() {
        return new JobRequest(title, composer, arranger, instrument, pupitre, targetInstrument, octaveShift);
    }

    String getSourcePath() {
        return sourcePath;
    }

    public int getPartNumber() {
        return partNumber;
    }

    public @Nullable String getOriginalFilename() {
        return originalFilename;
    }

    public @Nullable UUID getSubmittedBy() {
        return submittedBy;
    }

    /** Dernier travail demandé : traitement, regravure ou correction. */
    public JobKind getKind() {
        return kind;
    }

    /** Regravure (nouveaux réglages ou MusicXML corrigé) demandée et pas encore terminée. */
    public boolean isReengraving() {
        return kind != JobKind.PROCESS && (status == JobStatus.PENDING || status == JobStatus.RUNNING);
    }

    /** Essai sans compte : hors de portée des membres et du catalogue. */
    public boolean isNotifyByEmail() {
        return notifyByEmail;
    }

    public boolean isTrial() {
        return submittedBy == null;
    }

    /** Dépôt de ce membre, ou de n'importe quel membre pour un administrateur. */
    public boolean isVisibleTo(MemberIdentity member) {
        return !isTrial() && (member.role() == Role.ADMIN || member.id().equals(submittedBy));
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public @Nullable Instant getFinishedAt() {
        return finishedAt;
    }

    /** Dossier du volume où l'API range le fichier déposé. */
    static String uploadFolder(UUID id) {
        return "uploads/" + id;
    }

    /** Dossier du fichier déposé, partagé par toutes les parties qui en sont tirées. */
    String sourceFolder() {
        return sourcePath.substring(0, sourcePath.lastIndexOf('/'));
    }

    /** Dossier du volume où le worker range ce qu'il a tiré du traitement. */
    String resultFolder() {
        // convention du worker : result_paths dans worker/jobs/storage.py
        return "results/" + getId();
    }

    /** Chemin sur le volume d'une page de l'original, à partir de 1. */
    String originalPath(int page) {
        // convention du worker : ResultPaths.original dans worker/jobs/storage.py
        return resultFolder() + "/original-" + page + ".jpg";
    }

    /** MusicXML corrigé envoyé par le musicien, lu par le worker. */
    String correctionPath() {
        // convention du worker : ResultPaths.correction dans worker/jobs/storage.py
        return resultFolder() + "/correction";
    }

    /** Chemin sur le volume d'un fichier produit par le worker. */
    public String outputPath(FileKind kind) {
        String path = switch (kind) {
            case PORTRAIT_PDF -> portraitPdfPath;
            case LANDSCAPE_PDF -> landscapePdfPath;
            case MUSICXML -> musicxmlPath;
        };
        if (path == null) {
            throw new IllegalStateException("traitement " + getId() + " sans fichier " + kind);
        }
        return path;
    }

    /** Résultat JSON écrit par le worker (voir {@link WorkerJson}). */
    @Nullable
    String getResult() {
        return result;
    }

    public @Nullable String getErrorMessage() {
        return errorMessage;
    }
}
