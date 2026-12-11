package fr.byj6n.partitions.job;

/** @param token jeton secret du lien d'essai, donné une seule fois : seule son empreinte est gardée */
public record PublicJobCreated(String token) {}
