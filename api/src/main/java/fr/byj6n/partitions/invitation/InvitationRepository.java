package fr.byj6n.partitions.invitation;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface InvitationRepository extends JpaRepository<Invitation, UUID> {

    Optional<Invitation> findByTokenHash(byte[] tokenHash);

    /** Verrouillée : deux acceptations simultanées ne créent pas deux comptes. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Invitation> findLockedByTokenHash(byte[] tokenHash);

    @Query("select i from Invitation i where i.acceptedAt is null and i.expiresAt > :now order by i.createdAt desc")
    List<Invitation> findPending(Instant now);

    @Modifying(flushAutomatically = true)
    @Query("delete from Invitation i where i.email = :email and i.acceptedAt is null")
    void deletePending(String email);

    @Modifying
    @Query("delete from Invitation i where i.acceptedAt is null and i.expiresAt <= :now")
    int deleteExpired(Instant now);

    /** Invitations envoyées par {@code member}, attribuées à {@code heir}. */
    @Modifying
    @Query("update Invitation i set i.invitedBy = :heir where i.invitedBy = :member")
    int reassign(UUID member, UUID heir);
}
