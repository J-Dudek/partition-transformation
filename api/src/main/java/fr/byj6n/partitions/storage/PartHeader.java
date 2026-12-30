package fr.byj6n.partitions.storage;

import org.jspecify.annotations.Nullable;

/**
 * En-tête d'une partie : celui des pages gravées, du MusicXML téléchargé et du nom de ses fichiers.
 *
 * @param partLabel instrument et pupitre, par exemple « Trompette Sib 2 »
 */
public record PartHeader(
        String title, @Nullable String composer, @Nullable String arranger, String partLabel) {}
