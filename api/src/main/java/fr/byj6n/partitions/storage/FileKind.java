package fr.byj6n.partitions.storage;

import org.springframework.http.MediaType;

/** Fichiers produits pour une partie : le PDF à imprimer dans chaque sens et le MusicXML de l'aperçu. */
public enum FileKind {
    PORTRAIT_PDF("pdf", MediaType.APPLICATION_PDF, " (vertical)"),
    LANDSCAPE_PDF("pdf", MediaType.APPLICATION_PDF, " (horizontal)"),
    MUSICXML("musicxml", MediaType.parseMediaType("application/vnd.recordare.musicxml+xml"), "");

    private final String extension;
    private final MediaType mediaType;
    private final String qualifier;

    FileKind(String extension, MediaType mediaType, String qualifier) {
        this.extension = extension;
        this.mediaType = mediaType;
        this.qualifier = qualifier;
    }

    public String extension() {
        return extension;
    }

    public MediaType mediaType() {
        return mediaType;
    }

    /** Précision ajoutée au nom du fichier téléchargé, par exemple « (vertical) ». */
    public String qualifier() {
        return qualifier;
    }
}
