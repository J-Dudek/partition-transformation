package fr.byj6n.partitions.job;

/** Travail demandé au worker (V7__regravure.sql, V10__correction_musicxml.sql). */
public enum JobKind {
    /** Traitement complet d'un dépôt : reconnaissance, contrôle, gravure. */
    PROCESS,
    /** Regravure d'une partie déjà reconnue, avec les réglages du musicien. */
    ENGRAVE,
    /** MusicXML corrigé par le musicien à la place de la lecture d'Audiveris : contrôle et gravure. */
    CORRECT
}
