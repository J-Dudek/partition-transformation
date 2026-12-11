package fr.byj6n.partitions.invitation;

import fr.byj6n.partitions.common.AssignedIdEntity;
import fr.byj6n.partitions.member.Role;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

@Entity
@Table(name = "invitation")
class Invitation extends AssignedIdEntity {

    private String email;

    @Enumerated(EnumType.STRING)
    private Role role;

    private byte[] tokenHash;

    private UUID invitedBy;

    private Instant createdAt;

    private Instant expiresAt;

    private @Nullable Instant acceptedAt;

    protected Invitation() {}

    Invitation(String email, Role role, byte[] tokenHash, UUID invitedBy, Instant createdAt, Instant expiresAt) {
        super(UUID.randomUUID());
        this.email = email;
        this.role = role;
        this.tokenHash = tokenHash.clone();
        this.invitedBy = invitedBy;
        this.createdAt = createdAt;
        this.expiresAt = expiresAt;
    }

    String getEmail() {
        return email;
    }

    Role getRole() {
        return role;
    }

    UUID getInvitedBy() {
        return invitedBy;
    }

    Instant getCreatedAt() {
        return createdAt;
    }

    Instant getExpiresAt() {
        return expiresAt;
    }

    boolean isPending(Instant now) {
        return acceptedAt == null && expiresAt.isAfter(now);
    }

    void accept(Instant now) {
        this.acceptedAt = now;
    }
}
