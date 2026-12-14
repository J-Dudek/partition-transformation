package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.Fixtures;
import jakarta.servlet.http.Cookie;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * Actions sur toutes les parties tirées d'un même fichier : les publier, télécharger leurs PDF en
 * une archive, ou supprimer le fichier entier.
 */
class JobFileTest extends ApiTest {

    private static final String VISITOR = "203.0.113.9";
    private static final String CLARINET_1 = "Clarinette Sib 1";
    private static final String CLARINET_2 = "Clarinette Sib 2";
    private static final String CLARINET_3 = "Clarinette Sib 3";

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void chaque_partie_du_fichier_dit_son_etat() {
        List<UUID> parts = fixtures.succeedParts(submitted(lea, Map.of()), CLARINET_1, CLARINET_2, CLARINET_3);
        fixtures.start(parts.get(2));
        assertThat(publish(lea, parts.get(1))).hasStatus(HttpStatus.CREATED);

        MvcTestResult job = mvc.get()
                .uri(ApiPaths.JOBS + "/" + parts.getFirst())
                .cookie(lea)
                .exchange();

        assertThat(job)
                .bodyJson()
                .extractingPath("$.fileParts[*].status")
                .isEqualTo(List.of("SUCCEEDED", "SUCCEEDED", "RUNNING"));
        assertThat(job).bodyJson().extractingPath("$.fileParts[*].published").isEqualTo(List.of(false, true, false));
        assertThat(job).bodyJson().extractingPath("$.fileParts[*].needsReview").isEqualTo(List.of(false, false, false));
    }

    @Test
    void toutes_les_parties_pretes_se_publient_d_un_coup() {
        List<UUID> parts = fixtures.succeedParts(submitted(lea, Map.of()), CLARINET_1, CLARINET_2, CLARINET_3);
        assertThat(publish(lea, parts.get(1))).hasStatus(HttpStatus.CREATED);
        fixtures.fail(parts.get(2), "Aucune portée trouvée sur la page.");

        MvcTestResult published = publishFile(parts.get(1));

        assertThat(published).hasStatusOk();
        assertThat(published).bodyJson().extractingPath("$[*].label").isEqualTo(List.of(CLARINET_1));
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + parts.getFirst()).cookie(lea))
                .bodyJson()
                .extractingPath("$.fileParts[*].published")
                .isEqualTo(List.of(true, true, false));
    }

    @Test
    void tout_publier_attend_la_fin_de_chaque_traitement() {
        List<UUID> parts = fixtures.succeedParts(submitted(lea, Map.of()), CLARINET_1, CLARINET_2);
        fixtures.start(parts.get(1));

        MvcTestResult published = publishFile(parts.getFirst());

        assertThat(published).hasStatus(HttpStatus.CONFLICT);
        assertThat(published).bodyJson().extractingPath("$.detail").isEqualTo(JobService.FILE_IN_PROGRESS);
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + parts.getFirst()).cookie(lea))
                .bodyJson()
                .extractingPath("$.fileParts[*].published")
                .isEqualTo(List.of(false, false));
    }

    @Test
    void l_archive_reunit_les_pdf_de_chaque_partie_prete() throws IOException {
        List<UUID> parts = fixtures.succeedParts(submitted(lea, Map.of()), CLARINET_1, CLARINET_2, CLARINET_3);
        fixtures.start(parts.get(2));

        MvcTestResult archive = mvc.get()
                .uri(ApiPaths.JOBS + "/" + parts.get(1) + "/file/archive")
                .cookie(lea)
                .exchange();

        assertThat(archive).hasStatusOk();
        assertThat(archive).hasContentType("application/zip");
        assertThat(archive.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                .contains("filename*=UTF-8''Marche.zip");
        String portrait = new String(Fixtures.PORTRAIT_PDF, StandardCharsets.UTF_8);
        String landscape = new String(Fixtures.LANDSCAPE_PDF, StandardCharsets.UTF_8);
        assertThat(entries(archive))
                .containsExactly(
                        entry("Marche - Clarinette Sib 1 (vertical).pdf", portrait),
                        entry("Marche - Clarinette Sib 1 (horizontal).pdf", landscape),
                        entry("Marche - Clarinette Sib 2 (vertical).pdf", portrait),
                        entry("Marche - Clarinette Sib 2 (horizontal).pdf", landscape));
    }

    @Test
    void deux_parties_de_meme_nom_ne_s_ecrasent_pas_dans_l_archive() throws IOException {
        UUID id = submitted(lea, Map.of());
        fixtures.succeedParts(id, CLARINET_1, CLARINET_1);

        MvcTestResult archive = mvc.get()
                .uri(ApiPaths.JOBS + "/" + id + "/file/archive")
                .cookie(lea)
                .exchange();

        assertThat(entries(archive).keySet())
                .containsExactly(
                        "Marche - Clarinette Sib 1 (vertical).pdf",
                        "Marche - Clarinette Sib 1 (horizontal).pdf",
                        "Marche - Clarinette Sib 1 (vertical) 2.pdf",
                        "Marche - Clarinette Sib 1 (horizontal) 2.pdf");
    }

    @Test
    void un_fichier_sans_partie_prete_n_a_pas_d_archive() {
        UUID id = submitted(lea, Map.of());

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id + "/file/archive").cookie(lea))
                .hasStatus(HttpStatus.CONFLICT);
    }

    @Test
    void l_archive_d_un_essai_s_obtient_par_son_lien() throws IOException {
        String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
        fixtures.succeedParts(fixtures.trialId(token), CLARINET_1, CLARINET_2);

        MvcTestResult archive = mvc.get()
                .uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/file/archive")
                .exchange();

        assertThat(archive).hasStatusOk();
        assertThat(entries(archive)).hasSize(4);
    }

    @Test
    void le_fichier_entier_se_supprime() {
        UUID id = submitted(lea, Map.of());
        List<UUID> parts = fixtures.succeedParts(id, CLARINET_1, CLARINET_2);

        assertThat(deleteFile(parts.get(1))).hasStatus(HttpStatus.NO_CONTENT);

        for (UUID part : parts) {
            assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + part).cookie(lea)).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(fixtures.storage("results/" + part)).doesNotExist();
        }
        assertThat(fixtures.storage("uploads/" + id)).doesNotExist();
    }

    @Test
    void un_fichier_dont_une_partie_est_publiee_ne_se_supprime_pas_en_entier() {
        UUID id = submitted(lea, Map.of());
        List<UUID> parts = fixtures.succeedParts(id, CLARINET_1, CLARINET_2);
        assertThat(publish(lea, parts.get(1))).hasStatus(HttpStatus.CREATED);

        MvcTestResult deleted = deleteFile(id);

        assertThat(deleted).hasStatus(HttpStatus.CONFLICT);
        assertThat(deleted).bodyJson().extractingPath("$.detail").isEqualTo(JobService.FILE_PUBLISHED);
        assertThat(fixtures.storage("results/" + id)).exists();
    }

    @Test
    void un_fichier_en_cours_de_traitement_ne_se_supprime_pas_et_rien_n_est_efface() {
        UUID id = submitted(lea, Map.of());
        List<UUID> parts = fixtures.succeedParts(id, CLARINET_1, CLARINET_2);
        fixtures.start(parts.get(1));

        MvcTestResult deleted = deleteFile(id);

        assertThat(deleted).hasStatus(HttpStatus.CONFLICT);
        assertThat(deleted).bodyJson().extractingPath("$.detail").isEqualTo(JobService.FILE_IN_PROGRESS);
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea)).hasStatusOk();
        assertThat(fixtures.storage("results/" + id)).exists();
    }

    @Test
    void le_fichier_d_un_autre_membre_reste_introuvable() {
        UUID id = submitted(lea, Map.of());
        fixtures.succeedParts(id, CLARINET_1, CLARINET_2);
        lea = sessionFor(fixtures.musician("hugo@fanfare.test"));

        assertThat(publishFile(id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(deleteFile(id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id + "/file/archive").cookie(lea))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    private MvcTestResult publishFile(UUID job) {
        return mvc.post()
                .uri(ApiPaths.JOBS + "/" + job + "/file/publication")
                .cookie(lea)
                .with(xsrf())
                .exchange();
    }

    private MvcTestResult deleteFile(UUID job) {
        return mvc.delete()
                .uri(ApiPaths.JOBS + "/" + job + "/file")
                .cookie(lea)
                .with(xsrf())
                .exchange();
    }

    /** Fichiers de l'archive, dans leur ordre, avec leur contenu (texte dans ces tests). */
    private static Map<String, String> entries(MvcTestResult archive) throws IOException {
        Map<String, String> entries = new LinkedHashMap<>();
        try (ZipInputStream zip = new ZipInputStream(
                new ByteArrayInputStream(archive.getResponse().getContentAsByteArray()))) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                entries.put(entry.getName(), new String(zip.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
        return entries;
    }
}
