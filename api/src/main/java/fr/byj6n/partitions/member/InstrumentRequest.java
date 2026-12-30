package fr.byj6n.partitions.member;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.jspecify.annotations.Nullable;

/** Instrument (clé du catalogue) et pupitre que joue le membre ; tout vide pour ne plus en indiquer. */
public record InstrumentRequest(
        @Nullable String instrument,
        @Nullable @Min(1) @Max(9) Integer pupitre) {}
