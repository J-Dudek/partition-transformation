package fr.byj6n.partitions.job;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface ProcessingJobRepository extends JpaRepository<ProcessingJob, UUID> {

    /** Traitements du plus récent au plus ancien, les parties d'un même fichier dans leur ordre. */
    List<ProcessingJob> findBySubmittedByOrderByCreatedAtDescPartNumberAsc(UUID submittedBy, Limit limit);

    /** Dépôts de tous les membres, sans les essais sans compte, dans le même ordre. */
    List<ProcessingJob> findBySubmittedByIsNotNullOrderByCreatedAtDescPartNumberAsc(Limit limit);

    /** Dépôts de {@code member} confiés à {@code heir}. */
    @Modifying
    @Query(value = "UPDATE processing_job SET submitted_by = :heir WHERE submitted_by = :member", nativeQuery = true)
    int reassign(UUID member, UUID heir);

    /** Parties de ces fichiers déposés, chacune dans leur ordre. */
    List<ProcessingJob> findBySourcePathInOrderByPartNumberAsc(Collection<String> sourcePaths);

    Optional<ProcessingJob> findBySourcePathAndPartNumber(String sourcePath, int partNumber);

    boolean existsBySourcePath(String sourcePath);

    /**
     * Verrouille les parties d'un fichier déposé jusqu'à la fin de la transaction : de deux
     * suppressions simultanées de ses dernières parties, la seconde voit la première, et efface le
     * fichier.
     */
    @Query(
            value = "SELECT id FROM processing_job WHERE source_path = :sourcePath ORDER BY id FOR UPDATE",
            nativeQuery = true)
    List<UUID> lockFile(String sourcePath);

    Optional<ProcessingJob> findByPublicTokenHash(byte[] publicTokenHash);

    /**
     * Traitements terminés dont le membre attend un e-mail, verrouillés jusqu'à la fin de la
     * transaction : deux instances de l'API ne préviennent pas deux fois.
     */
    @Query(value = """
                    SELECT id FROM processing_job
                     WHERE notify_by_email AND notified_at IS NULL AND status IN ('SUCCEEDED', 'FAILED')
                     ORDER BY finished_at
                     LIMIT :limit
                       FOR UPDATE SKIP LOCKED
                    """, nativeQuery = true)
    List<UUID> lockFinishedToNotify(int limit);

    @Modifying
    @Query(value = "UPDATE processing_job SET notified_at = now() WHERE id IN (:ids)", nativeQuery = true)
    void markNotified(Collection<UUID> ids);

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
     * Remet en file une partie prête pour la regraver ({@code ENGRAVE}, avec ces réglages) ou la
     * remplacer par un MusicXML corrigé ({@code CORRECT}, avec les derniers réglages demandés),
     * publiée ou non : le catalogue suit ses fichiers. La condition est vérifiée par PostgreSQL : une
     * partie en cours de traitement n'est pas touchée. {@code finished_at} est gardé : la conservation
     * d'un essai ne repart pas.
     *
     * @param kind nom d'un {@link JobKind} autre que {@code PROCESS}
     * @param layout réglages (JSON lu par le worker) ; {@code null} garde les derniers demandés
     * @param metadata en-tête corrigé (JSON lu par le worker) ; {@code null} garde celui de la partie
     * @return 1 si la demande est enregistrée, 0 sinon
     */
    @Modifying(clearAutomatically = true)
    @Query(value = """
                    UPDATE processing_job
                       SET kind = :kind, layout = COALESCE(CAST(:layout AS jsonb), layout),
                           result = COALESCE(jsonb_set(result, '{metadata}', CAST(:metadata AS jsonb)), result),
                           status = 'PENDING', attempts = 0, run_after = now(),
                           error_message = NULL, error_details = NULL
                     WHERE id = :id AND status = 'SUCCEEDED'
                    """, nativeQuery = true)
    int requestRevision(UUID id, String kind, @Nullable String layout, @Nullable String metadata);
}
