package fr.byj6n.partitions.invitation;

import fr.byj6n.partitions.member.Role;
import java.time.Instant;
import java.util.UUID;

public record InvitationDto(UUID id, String email, Role role, Instant createdAt, Instant expiresAt) {

    static InvitationDto from(Invitation invitation) {
        return new InvitationDto(
                invitation.getId(),
                invitation.getEmail(),
                invitation.getRole(),
                invitation.getCreatedAt(),
                invitation.getExpiresAt());
    }
}
