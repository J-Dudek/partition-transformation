package fr.byj6n.partitions.invitation;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AcceptInvitationRequest(
        @NotBlank String token, @NotBlank @Size(max = 80) String displayName) {}
