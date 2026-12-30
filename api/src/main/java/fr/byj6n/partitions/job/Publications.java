package fr.byj6n.partitions.job;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/** Parties publiées au catalogue à partir de traitements (implémenté par le catalogue). */
public interface Publications {

    /** Identifiant de la partie publiée, pour chaque traitement qui en a une. */
    Map<UUID, UUID> partIdsByJob(Collection<UUID> jobIds);

    /**
     * L'en-tête d'un traitement est corrigé : sa partie, si elle est publiée, le suit au catalogue.
     *
     * @param author membre qui le corrige
     */
    void headerCorrected(UUID jobId, JobResult.Metadata header, UUID author);
}
