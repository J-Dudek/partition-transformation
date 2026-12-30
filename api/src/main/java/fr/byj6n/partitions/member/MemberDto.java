package fr.byj6n.partitions.member;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * @param instrument clé de l'instrument que joue le membre, s'il l'a indiqué
 * @param pupitre sa voix dans cet instrument
 */
public record MemberDto(
        UUID id,
        String email,
        String displayName,
        Role role,
        boolean active,
        @Nullable Instant lastLoginAt,
        @Nullable String instrument,
        @Nullable Integer pupitre) {

    static MemberDto from(Member member) {
        return new MemberDto(
                member.getId(),
                member.getEmail(),
                member.getDisplayName(),
                member.getRole(),
                member.isActive(),
                member.getLastLoginAt(),
                member.getInstrument(),
                member.getPupitre());
    }
}
