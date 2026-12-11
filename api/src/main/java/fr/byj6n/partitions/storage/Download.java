package fr.byj6n.partitions.storage;

import java.nio.charset.StandardCharsets;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;

/** Fichier d'une partie, nommé « Titre - Instrument pupitre (vertical).pdf » ou « … .musicxml ». */
public record Download(Resource content, FileKind kind, String filename) {

    private static final String FORBIDDEN_IN_FILENAMES = "[\\\\/:*?\"<>|\\p{Cntrl}]";

    public static Download of(Resource content, FileKind kind, String title, String partLabel) {
        String base = (title + " - " + partLabel)
                .replaceAll(FORBIDDEN_IN_FILENAMES, "_")
                .strip();
        return new Download(content, kind, base + kind.qualifier() + "." + kind.extension());
    }

    /** Affiché par le navigateur (aperçu, impression), téléchargeable sous son nom. */
    public ResponseEntity<Resource> toResponse() {
        ContentDisposition disposition = ContentDisposition.inline()
                .filename(filename, StandardCharsets.UTF_8)
                .build();
        return ResponseEntity.ok()
                .contentType(kind.mediaType())
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .body(content);
    }
}
