package fr.byj6n.partitions.common;

import java.util.Locale;
import org.jspecify.annotations.Nullable;

/** Normalisation des saisies. */
public final class Texts {

    private Texts() {}

    /** Texte sans espaces superflus, ou {@code null} s'il est vide. */
    public static @Nullable String clean(@Nullable String text) {
        if (text == null) {
            return null;
        }
        String trimmed = text.strip();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /** Adresse e-mail comparable : sans espaces, en minuscules ; chaîne vide si absente. */
    public static String email(@Nullable String email) {
        String cleaned = clean(email);
        return cleaned == null ? "" : cleaned.toLowerCase(Locale.ROOT);
    }

    /** Motif {@code LIKE} « contient », insensible à la casse, sans jokers venus de la saisie. */
    public static String containsPattern(@Nullable String query) {
        String cleaned = clean(query);
        if (cleaned == null) {
            return "%";
        }
        String escaped = cleaned.toLowerCase(Locale.ROOT)
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
        return "%" + escaped + "%";
    }
}
