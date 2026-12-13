package fr.byj6n.partitions.job;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface ProcessingJobRepository extends JpaRepository<ProcessingJob, UUID> {

    List<ProcessingJob> findBySubmittedByOrderByCreatedAtDesc(UUID submittedBy, Limit limit);

    Optional<ProcessingJob> findByPublicTokenHash(byte[] publicTokenHash);

    /** Essais publics terminés (réussis ou échoués) avant {@code limit}. */
    List<ProcessingJob> findBySubmittedByIsNullAndFinishedAtBefore(Instant limit);

    /** Essais publics qui attendent le worker ou qu'il traite. */
    @Query(
            value =
                    "SELECT count(*) FROM processing_job WHERE submitted_by IS NULL AND status IN ('PENDING', 'RUNNING')",
            nativeQuery = true)
    long countWaitingTrials();

    /**
     * Supprime le traitement sauf s'il est en cours. La condition est vérifiée par PostgreSQL au
     * moment de la suppression : un worker qui le réclame au même instant l'emporte.
     *
     * @return 1 si le traitement est supprimé, 0 sinon
     */
    @Modifying
    @Query(value = "DELETE FROM processing_job WHERE id = :id AND status <> 'RUNNING'", nativeQuery = true)
    int deleteUnlessRunning(UUID id);

    /**
     * Remet en file une partie prête pour la regraver avec ces réglages (JSON lu par le worker). La
     * condition est vérifiée par PostgreSQL : une partie en cours de traitement, ou publiée entre-temps,
     * n'est pas touchée. {@code finished_at} est gardé : la conservation d'un essai ne repart pas.
     *
     * @return 1 si la regravure est demandée, 0 sinon
     */
    @Modifying(clearAutomatically = true)
    @Query(value = """
                    UPDATE processing_job
                       SET kind = 'ENGRAVE', layout = CAST(:layout AS jsonb), status = 'PENDING',
                           attempts = 0, run_after = now(), error_message = NULL, error_details = NULL
                     WHERE id = :id AND status = 'SUCCEEDED'
                       AND NOT EXISTS (SELECT 1 FROM part WHERE part.job_id = processing_job.id)
                    """, nativeQuery = true)
    int requestEngraving(UUID id, String layout);
}
