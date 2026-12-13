package fr.byj6n.partitions.job;

import java.time.Instant;
import org.jspecify.annotations.Nullable;

/**
 * Essai sans compte vu par son visiteur : ni identifiant interne, ni lien avec le catalogue.
 *
 * @param reengraving regravure demandée et pas encore terminée : {@code result} décrit la précédente
 * @param expiresAt fin de disponibilité du résultat, puis effacement ; rien tant qu'il est en cours
 */
public record PublicJobDto(
        JobStatus status,
        boolean reengraving,
        @Nullable String originalFilename,
        JobRequest request,
        @Nullable JobResult result,
        @Nullable String errorMessage,
        Instant createdAt,
        @Nullable Instant finishedAt,
        @Nullable Instant expiresAt) {}
