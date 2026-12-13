package fr.byj6n.partitions.job;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/** Parties publiées au catalogue à partir de traitements (implémenté par le catalogue). */
public interface Publications {

    /** Identifiant de la partie publiée, pour chaque traitement qui en a une. */
    Map<UUID, UUID> partIdsByJob(Collection<UUID> jobIds);
}
