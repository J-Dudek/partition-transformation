package fr.byj6n.partitions.invitation;

import fr.byj6n.partitions.member.Role;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import org.jspecify.annotations.Nullable;

/** @param role {@code MUSICIAN} si absent */
public record CreateInvitationRequest(
        @NotBlank @Email String email, @Nullable Role role) {}
