package fr.byj6n.partitions.member;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

public record MemberDto(
        UUID id,
        String email,
        String displayName,
        Role role,
        boolean active,
        @Nullable Instant lastLoginAt) {

    static MemberDto from(Member member) {
        return new MemberDto(
                member.getId(),
                member.getEmail(),
                member.getDisplayName(),
                member.getRole(),
                member.isActive(),
                member.getLastLoginAt());
    }
}
