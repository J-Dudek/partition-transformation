package fr.byj6n.partitions.job;

import jakarta.validation.constraints.NotNull;

/** Demande de regravure : réglages de chacun des deux sens de page A5. */
public record EngravingRequest(
        @NotNull LayoutSettings portrait, @NotNull LayoutSettings landscape) {}
