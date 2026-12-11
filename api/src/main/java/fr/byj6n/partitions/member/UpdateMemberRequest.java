package fr.byj6n.partitions.member;

import org.jspecify.annotations.Nullable;

/** Changements demandés par un administrateur ; un champ absent reste inchangé. */
public record UpdateMemberRequest(
        @Nullable Role role, @Nullable Boolean active) {}
