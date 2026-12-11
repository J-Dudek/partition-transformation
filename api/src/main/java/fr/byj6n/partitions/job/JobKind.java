package fr.byj6n.partitions.job;

/** Travail demandé au worker (V7__regravure.sql). */
public enum JobKind {
    /** Traitement complet d'un dépôt : reconnaissance, contrôle, gravure. */
    PROCESS,
    /** Regravure d'une partie déjà reconnue, avec les réglages du musicien. */
    ENGRAVE
}
