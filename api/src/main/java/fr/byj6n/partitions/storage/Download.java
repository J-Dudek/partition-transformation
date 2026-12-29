package fr.byj6n.partitions.storage;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/**
 * Fichier d'une partie, nommé « Titre - Instrument pupitre (vertical).pdf », « … .musicxml » ou
 * « … (original 2).jpg », ou archive de plusieurs, nommée « Titre.zip ».
 */
public record Download(Resource content, MediaType mediaType, String filename) {

    private static final String FORBIDDEN_IN_FILENAMES = "[\\\\/:*?\"<>|\\p{Cntrl}]";
    private static final MediaType ZIP = MediaType.parseMediaType("application/zip");

    /** Fichier produit pour une partie ; le MusicXML reçoit l'en-tête que portent déjà les PDF. */
    public static Download of(Resource content, FileKind kind, PartHeader header) {
        Resource described = kind == FileKind.MUSICXML ? MusicXmlHeader.write(content, header) : content;
        return named(described, kind.mediaType(), header, kind.qualifier() + "." + kind.extension());
    }

    /** Page de l'original d'où vient la partie, à comparer avec la gravure. */
    public static Download originalPage(Resource content, int page, PartHeader header) {
        return named(content, MediaType.IMAGE_JPEG, header, " (original " + page + ").jpg");
    }

    /**
     * Archive ZIP de ces fichiers, dans leur ordre ; deux fichiers de même nom (deux parties au même
     * libellé) sont numérotés plutôt que de s'écraser.
     */
    public static Download archive(List<Download> files, String title) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        Set<String> names = new HashSet<>();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (Download file : files) {
                zip.putNextEntry(new ZipEntry(unique(file.filename(), names)));
                try (InputStream content = file.content().getInputStream()) {
                    content.transferTo(zip);
                }
                zip.closeEntry();
            }
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
        return new Download(new ByteArrayResource(bytes.toByteArray()), ZIP, safe(title) + ".zip");
    }

    /** @param title titre du signet qui mène à ce PDF */
    public record Chapter(String title, Resource pdf) {}

    /**
     * Ces PDF mis bout à bout en un seul, nommé comme la partie d'un musicien : « Concert - Cor Fa 1
     * (vertical).pdf ».
     */
    public static Download booklet(List<Chapter> chapters, FileKind kind, String title, String partLabel) {
        Resource merged = new ByteArrayResource(PdfBooklet.merge(chapters, title));
        return of(merged, kind, new PartHeader(title, null, null, partLabel));
    }

    private static Download named(Resource content, MediaType mediaType, PartHeader header, String suffix) {
        return new Download(content, mediaType, safe(header.title() + " - " + header.partLabel()) + suffix);
    }

    private static String safe(String name) {
        return name.replaceAll(FORBIDDEN_IN_FILENAMES, "_").strip();
    }

    /** « Nom.pdf », sinon « Nom 2.pdf », « Nom 3.pdf »… : le premier que {@code taken} n'a pas encore. */
    private static String unique(String filename, Set<String> taken) {
        int dot = filename.lastIndexOf('.');
        String stem = filename.substring(0, dot);
        String extension = filename.substring(dot);
        String candidate = filename;
        for (int number = 2; !taken.add(candidate); number++) {
            candidate = stem + " " + number + extension;
        }
        return candidate;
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
