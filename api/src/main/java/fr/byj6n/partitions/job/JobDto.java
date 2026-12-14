package fr.byj6n.partitions.job;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * @param reengraving regravure (nouveaux réglages ou MusicXML corrigé) demandée et pas encore terminée :
 *     {@code result} décrit la précédente
 * @param kind dernier travail demandé (traitement, regravure ou correction) : ce dont parlent
 *     {@code reengraving} et {@code errorMessage}
 * @param notifyByEmail le membre recevra un e-mail à la fin du traitement
 * @param errorMessage message destiné au musicien quand le traitement, ou la dernière regravure, a échoué
 * @param partId partie du catalogue issue de ce traitement, une fois publiée
 * @param partNumber rang de la partie dans le fichier déposé, à partir de 1
 * @param fileParts parties tirées du même fichier, celle-ci comprise, dans leur ordre, avec leur état
 *     pour agir sur toutes à la fois (publier, télécharger, supprimer)
 * @param submitterName nom affiché du membre qui a déposé la partition ; absent pour un essai sans compte
 */
public record JobDto(
        UUID id,
        JobStatus status,
        boolean reengraving,
        JobKind kind,
        boolean notifyByEmail,
        @Nullable String originalFilename,
        JobRequest request,
        @Nullable JobResult result,
        @Nullable String errorMessage,
        Instant createdAt,
        @Nullable Instant finishedAt,
        @Nullable UUID partId,
        int partNumber,
        List<FilePart> fileParts,
        @Nullable String submitterName) {

    /**
     * @param label libellé de la partie, une fois reconnue
     * @param published partie publiée au catalogue
     * @param needsReview reconnaissance à relire avant publication
     */
    public record FilePart(
            UUID id, int number, @Nullable String label, JobStatus status, boolean published, boolean needsReview) {}
}
