package fr.byj6n.partitions.job;

import java.time.Instant;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Essai sans compte vu par son visiteur : ni identifiant interne, ni lien avec le catalogue. Chaque
 * partie du fichier déposé s'ouvre par le même lien, avec son rang.
 *
 * @param reengraving regravure (nouveaux réglages ou MusicXML corrigé) demandée et pas encore terminée :
 *     {@code result} décrit la précédente
 * @param kind dernier travail demandé (traitement, regravure ou correction) : ce dont parlent
 *     {@code reengraving} et {@code errorMessage}
 * @param expiresAt fin de disponibilité du résultat, puis effacement ; rien tant qu'il est en cours
 * @param partNumber rang de la partie dans le fichier déposé, à partir de 1
 * @param fileParts parties tirées du même fichier, celle-ci comprise, dans leur ordre
 */
public record PublicJobDto(
        JobStatus status,
        boolean reengraving,
        JobKind kind,
        @Nullable String originalFilename,
        JobRequest request,
        @Nullable JobResult result,
        @Nullable String errorMessage,
        Instant createdAt,
        @Nullable Instant finishedAt,
        @Nullable Instant expiresAt,
        int partNumber,
        List<FilePart> fileParts) {

    /** @param label libellé de la partie, une fois reconnue */
    public record FilePart(int number, @Nullable String label) {}
}
