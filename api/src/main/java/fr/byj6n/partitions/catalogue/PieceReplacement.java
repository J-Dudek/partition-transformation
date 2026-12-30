package fr.byj6n.partitions.catalogue;

import java.util.UUID;

/**
 * Prévient les modules qui citent un morceau qu'il disparaît au profit d'un autre : sa dernière partie
 * vient de le rejoindre, une fois son en-tête corrigé.
 */
public interface PieceReplacement {

    /** Dans la transaction de la correction, avant l'effacement de {@code piece}. */
    void replace(UUID piece, UUID replacement);
}
