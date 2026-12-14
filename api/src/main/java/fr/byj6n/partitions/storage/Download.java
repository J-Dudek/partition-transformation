package fr.byj6n.partitions.storage;

import java.nio.charset.StandardCharsets;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/**
 * Fichier d'une partie, nommé « Titre - Instrument pupitre (vertical).pdf », « … .musicxml » ou
 * « … (original 2).jpg ».
 */
public record Download(Resource content, MediaType mediaType, String filename) {

    private static final String FORBIDDEN_IN_FILENAMES = "[\\\\/:*?\"<>|\\p{Cntrl}]";

    public static Download of(Resource content, FileKind kind, String title, String partLabel) {
        return named(content, kind.mediaType(), title, partLabel, kind.qualifier() + "." + kind.extension());
    }

    /** Page de l'original d'où vient la partie, à comparer avec la gravure. */
    public static Download originalPage(Resource content, int page, String title, String partLabel) {
        return named(content, MediaType.IMAGE_JPEG, title, partLabel, " (original " + page + ").jpg");
    }

    private static Download named(
            Resource content, MediaType mediaType, String title, String partLabel, String suffix) {
        String base = (title + " - " + partLabel)
                .replaceAll(FORBIDDEN_IN_FILENAMES, "_")
                .strip();
        return new Download(content, mediaType, base + suffix);
    }

    /** Affiché par le navigateur (aperçu, impression), téléchargeable sous son nom. */
    public ResponseEntity<Resource> toResponse() {
        ContentDisposition disposition = ContentDisposition.inline()
                .filename(filename, StandardCharsets.UTF_8)
                .build();
        return ResponseEntity.ok()
                .contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .body(content);
    }
}
