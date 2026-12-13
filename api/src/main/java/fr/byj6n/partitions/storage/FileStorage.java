package fr.byj6n.partitions.storage;

import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.config.AppProperties;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Comparator;
import java.util.stream.Stream;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Component;

/**
 * Volume partagé avec le worker. Les chemins sont relatifs à sa racine (ceux de la base) et ne
 * peuvent pas en sortir.
 */
@Component
public class FileStorage {

    static final String MISSING = "Ce fichier n'est plus disponible.";

    private final Path root;

    FileStorage(AppProperties properties) {
        this.root = properties.storageRoot().toAbsolutePath().normalize();
    }

    /** Écriture atomique : le worker ne lit jamais un fichier à moitié écrit. */
    public void write(String relative, InputStream content) {
        Path target = resolve(relative);
        Path folder = target.getParent();
        try {
            Files.createDirectories(folder);
            Path temporary = Files.createTempFile(folder, "." + target.getFileName(), ".tmp");
            try {
                Files.copy(content, temporary, StandardCopyOption.REPLACE_EXISTING);
                readableByWorker(temporary);
                Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(temporary);
            }
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }

    public Resource read(String relative) {
        Path path = resolve(relative);
        if (!Files.isRegularFile(path)) {
            throw ApiException.notFound(MISSING);
        }
        return new FileSystemResource(path);
    }

    /** Supprime un dossier et son contenu (dépôt abandonné). */
    public void deleteFolder(String relative) {
        Path folder = resolve(relative);
        if (!Files.exists(folder)) {
            return;
        }
        try (Stream<Path> paths = Files.walk(folder)) {
            for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) {
                Files.delete(path);
            }
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }

    Path resolve(String relative) {
        Path path = root.resolve(relative).normalize();
        if (relative.isBlank() || !path.startsWith(root) || path.equals(root)) {
            throw new IllegalArgumentException("chemin hors du volume : " + relative);
        }
        return path;
    }

    private static void readableByWorker(Path file) throws IOException {
        if (file.getFileSystem().supportedFileAttributeViews().contains("posix")) {
            Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-r--r--"));
        }
    }
}
