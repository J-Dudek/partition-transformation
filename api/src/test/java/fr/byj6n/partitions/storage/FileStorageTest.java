package fr.byj6n.partitions.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.support.TestProperties;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

class FileStorageTest {

    private static final byte[] CONTENT = "partition".getBytes(StandardCharsets.UTF_8);

    @TempDir
    private Path root;

    private FileStorage storage() {
        return new FileStorage(TestProperties.withStorage(root));
    }

    @Test
    void un_fichier_ecrit_est_lisible_par_le_worker() throws IOException {
        storage().write("uploads/1/depot", new ByteArrayInputStream(CONTENT));

        Path written = root.resolve("uploads/1/depot");
        assertThat(written).hasBinaryContent(CONTENT);
        assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(written)))
                .isEqualTo("rw-r--r--");
    }

    @Test
    void une_ecriture_interrompue_ne_laisse_aucun_fichier() throws IOException {
        InputStream broken = new InputStream() {
            @Override
            public int read() throws IOException {
                throw new IOException("connexion coupée");
            }
        };

        assertThatThrownBy(() -> storage().write("uploads/1/depot", broken)).hasRootCauseMessage("connexion coupée");

        try (var files = Files.list(root.resolve("uploads/1"))) {
            assertThat(files).isEmpty();
        }
    }

    @Test
    void un_fichier_absent_est_signale_au_musicien() {
        assertThatThrownBy(() -> storage().read("results/1/partie.pdf"))
                .isInstanceOfSatisfying(
                        ApiException.class, error -> assertThat(error.status()).isEqualTo(HttpStatus.NOT_FOUND))
                .hasMessage(FileStorage.MISSING);
    }

    @Test
    void un_fichier_present_est_servi() throws IOException {
        storage().write("results/1/partie.pdf", new ByteArrayInputStream(CONTENT));

        assertThat(storage().read("results/1/partie.pdf").getContentAsByteArray())
                .isEqualTo(CONTENT);
    }

    @Test
    void un_dossier_de_depot_est_supprime_avec_son_contenu() {
        storage().write("uploads/1/depot", new ByteArrayInputStream(CONTENT));
        storage().write("uploads/1/sous/fichier", new ByteArrayInputStream(CONTENT));

        storage().deleteFolder("uploads/1");
        storage().deleteFolder("uploads/absent");

        assertThat(root.resolve("uploads/1")).doesNotExist();
        assertThat(root.resolve("uploads")).isDirectory();
    }

    @ParameterizedTest
    @ValueSource(strings = {"../hors-volume", "uploads/../../etc/passwd", "/etc/passwd", "", " ", "."})
    void aucun_chemin_ne_sort_du_volume(String relative) {
        assertThatThrownBy(() -> storage().resolve(relative)).isInstanceOf(IllegalArgumentException.class);
    }
}
