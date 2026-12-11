package fr.byj6n.partitions.member;

import java.io.Serializable;
import java.util.UUID;

/** Ce que la sécurité retient d'un membre actif, le temps de sa session (sérialisée en base). */
public record MemberIdentity(UUID id, String email, String displayName, Role role) implements Serializable {

    static MemberIdentity from(Member member) {
        return new MemberIdentity(member.getId(), member.getEmail(), member.getDisplayName(), member.getRole());
    }
}
