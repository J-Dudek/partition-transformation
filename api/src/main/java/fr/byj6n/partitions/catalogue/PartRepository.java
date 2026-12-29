package fr.byj6n.partitions.catalogue;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface PartRepository extends JpaRepository<Part, UUID> {

    /** Identifiants (traitement, partie) des traitements publiés parmi {@code jobIds}. */
    interface Publication {
        UUID getJobId();

        UUID getPartId();
    }

    @Query("select p.job.id as jobId, p.id as partId from Part p where p.job.id in :jobIds")
    List<Publication> findPublications(Collection<UUID> jobIds);

    boolean existsByJobId(UUID jobId);

    Optional<Part> findByJobId(UUID jobId);

    /** Avec leur traitement, dont le résultat donne le nombre de pages. */
    @EntityGraph(attributePaths = "job")
    List<Part> findByPieceId(UUID pieceId);

    long countByPieceId(UUID pieceId);

    /** Parties publiées par {@code member}, attribuées à {@code heir}. */
    @Modifying
    @Query("update Part p set p.createdBy = :heir where p.createdBy = :member")
    int reassign(UUID member, UUID heir);
}
