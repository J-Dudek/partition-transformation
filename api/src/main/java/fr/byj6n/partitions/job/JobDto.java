package fr.byj6n.partitions.job;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * @param reengraving regravure demandée et pas encore terminée : {@code result} décrit la précédente
 * @param errorMessage message destiné au musicien quand le traitement, ou la dernière regravure, a échoué
 * @param partId partie du catalogue issue de ce traitement, une fois publiée
 */
public record JobDto(
        UUID id,
        JobStatus status,
        boolean reengraving,
        @Nullable String originalFilename,
        JobRequest request,
        @Nullable JobResult result,
        @Nullable String errorMessage,
        Instant createdAt,
        @Nullable Instant finishedAt,
        @Nullable UUID partId) {}
