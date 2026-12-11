package fr.byj6n.partitions.storage;

import java.util.Arrays;
import java.util.Locale;

/**
 * Sens de la page A5. Chaque partie est gravée dans les deux : le musicien choisit au
 * téléchargement. Écrit en minuscules ({@code portrait}, {@code landscape}), comme côté worker.
 */
public enum Orientation {
    PORTRAIT(FileKind.PORTRAIT_PDF),
    LANDSCAPE(FileKind.LANDSCAPE_PDF);

    private final FileKind pdf;

    Orientation(FileKind pdf) {
        this.pdf = pdf;
    }

    public static Orientation fromValue(String value) {
        return Arrays.stream(values())
                .filter(orientation -> orientation.value().equals(value))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("orientation inconnue : " + value));
    }

    public String value() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** PDF gravé dans ce sens. */
    public FileKind pdf() {
        return pdf;
    }
}
