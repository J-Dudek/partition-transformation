package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.job.JobResult;
import fr.byj6n.partitions.job.Publications;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

@Component
class CataloguePublications implements Publications {

    private final PartRepository parts;
    private final PieceRegistry registry;

    CataloguePublications(PartRepository parts, PieceRegistry registry) {
        this.parts = parts;
        this.registry = registry;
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

    @Override
    public void headerCorrected(UUID jobId, JobResult.Metadata header, UUID author) {
        parts.findByJobId(jobId).ifPresent(part -> registry.follow(part, header, author));
    }
}
