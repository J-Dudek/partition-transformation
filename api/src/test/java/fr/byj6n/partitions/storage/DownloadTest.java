package fr.byj6n.partitions.storage;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

class DownloadTest {

    private static final Resource CONTENT = new ByteArrayResource(new byte[] {1});

    @Test
    void le_nom_reprend_le_titre_et_la_partie() {
        assertThat(Download.of(CONTENT, FileKind.PORTRAIT_PDF, header("Marche", "Trompette Sib 2"))
                        .filename())
                .isEqualTo("Marche - Trompette Sib 2 (vertical).pdf");
        assertThat(Download.of(CONTENT, FileKind.LANDSCAPE_PDF, header("Marche", "Trompette Sib 2"))
                        .filename())
                .isEqualTo("Marche - Trompette Sib 2 (horizontal).pdf");
        assertThat(Download.of(CONTENT, FileKind.MUSICXML, header("Marche", "Cor Fa 1"))
                        .filename())
                .isEqualTo("Marche - Cor Fa 1.musicxml");
    }

    @Test
    void une_page_de_l_original_est_une_image_numerotee() {
        Download page = Download.originalPage(CONTENT, 2, header("Marche", "Cor Fa 1"));

        assertThat(page.filename()).isEqualTo("Marche - Cor Fa 1 (original 2).jpg");
        assertThat(page.toResponse().getHeaders().getContentType()).isEqualTo(MediaType.IMAGE_JPEG);
    }

    @Test
    void les_caracteres_interdits_dans_un_nom_de_fichier_sont_remplaces() {
        assertThat(Download.of(CONTENT, FileKind.PORTRAIT_PDF, header("Été/Hiver: \"live\"?", "Tuba\t1"))
                        .filename())
                .isEqualTo("Été_Hiver_ _live__ - Tuba_1 (vertical).pdf");
    }

    @Test
    void la_reponse_s_affiche_dans_le_navigateur_avec_le_bon_type() {
        ResponseEntity<Resource> response = Download.of(CONTENT, FileKind.LANDSCAPE_PDF, header("Été", "Cor Fa 1"))
                .toResponse();

        assertThat(response.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_PDF);
        ContentDisposition disposition = response.getHeaders().getContentDisposition();
        assertThat(disposition.isInline()).isTrue();
        assertThat(disposition.getFilename()).isEqualTo("Été - Cor Fa 1 (horizontal).pdf");
        assertThat(response.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION))
                .contains("filename*=UTF-8''");
        assertThat(response.getBody()).isSameAs(CONTENT);
    }

    private static PartHeader header(String title, String partLabel) {
        return new PartHeader(title, null, null, partLabel);
    }
}
