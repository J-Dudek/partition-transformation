package fr.byj6n.partitions.instrument;

import org.jspecify.annotations.Nullable;

/** Instrument du catalogue partagé avec le worker ({@code contracts/instruments.json}). */
public record Instrument(String key, String name, String tonality, boolean transposable) {

    /**
     * Libellé d'une partie de cet instrument : « Trompette Sib 2 ». Même règle que celui du worker
     * ({@code ScoreMetadata.part_label} dans worker/pipeline/metadata.py).
     */
    public String label(@Nullable Integer pupitre) {
        return pupitre == null ? name : name + " " + pupitre;
    }
}
