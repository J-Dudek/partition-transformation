package fr.byj6n.partitions.member;

import java.util.UUID;

/**
 * Ce qu'un membre supprimé laisse derrière lui (dépôts, parties publiées, invitations), repris par
 * l'administrateur qui supprime son compte : chaque module qui en garde l'implémente.
 */
public interface MemberHandover {

    /** Transfère à {@code heir} ce qui appartient à {@code member}, dans la transaction de la suppression. */
    void handOver(UUID member, UUID heir);
}
