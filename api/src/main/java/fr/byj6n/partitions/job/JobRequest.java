package fr.byj6n.partitions.job;

import org.jspecify.annotations.Nullable;

/** Saisie du musicien au dépôt ; les champs absents sont déduits de la partition par le worker. */
public record JobRequest(
        @Nullable String title,
        @Nullable String composer,
        @Nullable String arranger,
        @Nullable String instrument,
        @Nullable Integer pupitre,
        @Nullable String targetInstrument,
        int octaveShift) {}
