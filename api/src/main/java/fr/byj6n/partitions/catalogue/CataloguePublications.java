package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.job.Publications;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

@Component
class CataloguePublications implements Publications {

    private final PartRepository parts;

    CataloguePublications(PartRepository parts) {
        this.parts = parts;
    }

    @Override
    public Map<UUID, UUID> partIdsByJob(Collection<UUID> jobIds) {
        if (jobIds.isEmpty()) {
            return Map.of();
        }
        return parts.findPublications(jobIds).stream()
                .collect(Collectors.toUnmodifiableMap(
                        PartRepository.Publication::getJobId, PartRepository.Publication::getPartId));
    }
}
