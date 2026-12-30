package fr.byj6n.partitions.catalogue;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.job.JobService;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.Fixtures;
import jakarta.servlet.http.Cookie;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class CatalogueTest extends ApiTest {

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void une_partie_reussie_est_publiee_avec_l_en_tete_grave() {
        UUID job = graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2");

        MvcTestResult published = publish(lea, job);

        assertThat(published).hasStatus(HttpStatus.CREATED);
        assertThat(published).bodyJson().extractingPath("$.label").isEqualTo("Trompette Sib 2");
        assertThat(published).bodyJson().extractingPath("$.pageCounts.portrait").isEqualTo(2);
        assertThat(published)
                .bodyJson()
                .extractingPath("$.pageCounts.landscape")
                .isEqualTo(3);
        String part = read(published, "$.id");
        assertThat(published).hasHeader(HttpHeaders.LOCATION, ApiPaths.PARTS + "/" + part);
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + job).cookie(lea))
                .bodyJson()
                .extractingPath("$.partId")
                .isEqualTo(part);
        assertThat(mvc.get().uri(ApiPaths.JOBS).cookie(lea))
                .bodyJson()
                .extractingPath("$[0].partId")
                .isEqualTo(part);
    }

    @Test
    void une_partie_n_est_publiee_qu_une_fois() {
        UUID job = graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2");
        publish(lea, job);

        assertThat(publish(lea, job))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(CatalogueService.ALREADY_PUBLISHED);
    }

    @Test
    void un_traitement_inacheve_ne_se_publie_pas() {
        UUID job = submitted(lea, Map.of());

        assertThat(publish(lea, job))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.NOT_READY);
    }

    @Test
    void on_ne_publie_pas_le_depot_d_un_autre() {
        UUID job = graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2");

        assertThat(publish(sessionFor(fixtures.musician("paul@fanfare.test")), job))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void les_parties_d_un_morceau_vont_des_aigus_aux_percussions() {
        Cookie paul = sessionFor(fixtures.musician("paul@fanfare.test"));
        publish(lea, graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2"));
        publish(paul, graved(paul, "MARCHE", "trompette-sib", 1, "Trompette Sib 1"));
        String piece = read(publish(lea, graved(lea, "Marche", "clarinette-sib", 1, "Clarinette Sib 1")), "$.pieceId");

        MvcTestResult result =
                mvc.get().uri(ApiPaths.PIECES + "/" + piece).cookie(paul).exchange();

        assertThat(result).bodyJson().extractingPath("$.title").isEqualTo("Marche");
        assertThat(result).bodyJson().extractingPath("$.composer").isEqualTo("Anonyme");
        assertThat(result)
                .bodyJson()
                .extractingPath("$.parts[*].label")
                .asArray()
                .containsExactly("Clarinette Sib 1", "Trompette Sib 1", "Trompette Sib 2");
    }

    @Test
    void les_parties_dont_le_compositeur_est_mal_lu_rejoignent_le_meme_morceau() {
        String piece = read(
                publish(lea, graved(lea, "Marche turque", "W. A. Mozart", "clarinette-sib", 1, "Clarinette Sib 1")),
                "$.pieceId");
        publish(lea, graved(lea, "Marche turque", "W. A. Mozarl", "clarinette-sib", 2, "Clarinette Sib 2"));
        publish(lea, graved(lea, "Marche turque", null, "trompette-sib", 1, "Trompette Sib 1"));

        assertThat(mvc.get().uri(ApiPaths.PIECES).cookie(lea))
                .bodyJson()
                .extractingPath("$[*].partCount")
                .asArray()
                .containsExactly(3);
        assertThat(mvc.get().uri(ApiPaths.PIECES + "/" + piece).cookie(lea))
                .bodyJson()
                .extractingPath("$.composer")
                .isEqualTo("W. A. Mozart");
    }

    @Test
    void deux_compositeurs_differents_font_deux_morceaux_du_meme_titre() {
        publish(lea, graved(lea, "Ave Maria", "Franz Schubert", "trompette-sib", 1, "Trompette Sib 1"));
        publish(lea, graved(lea, "Ave Maria", "Charles Gounod", "trompette-sib", 1, "Trompette Sib 1"));

        assertThat(mvc.get().uri(ApiPaths.PIECES).cookie(lea))
                .bodyJson()
                .extractingPath("$[*].composer")
                .asArray()
                .containsExactlyInAnyOrder("Franz Schubert", "Charles Gounod");
    }

    @Test
    void la_recherche_porte_sur_le_titre_et_le_compositeur() {
        publish(lea, graved(lea, "Marche de Radetzky", "trompette-sib", 1, "Trompette Sib 1"));
        publish(lea, graved(lea, "La Bamba", "trompette-sib", 1, "Trompette Sib 1"));
        publish(lea, graved(lea, "100% fanfare", "trompette-sib", 1, "Trompette Sib 1"));

        assertThat(search("radetz")).containsExactly("Marche de Radetzky");
        assertThat(search("ANONYME")).containsExactly("100% fanfare", "La Bamba", "Marche de Radetzky");
        assertThat(search("0%")).containsExactly("100% fanfare");
        assertThat(search("%")).containsExactly("100% fanfare");
        assertThat(search("")).hasSize(3);
        assertThat(mvc.get().uri(ApiPaths.PIECES).cookie(lea))
                .bodyJson()
                .extractingPath("$[0].partCount")
                .isEqualTo(1);
    }

    @Test
    void tous_les_membres_telechargent_les_parties_publiees() {
        String part = read(publish(lea, graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2")), "$.id");
        Cookie paul = sessionFor(fixtures.musician("paul@fanfare.test"));

        MvcTestResult pdf =
                mvc.get().uri(ApiPaths.PARTS + "/" + part + "/pdf").cookie(paul).exchange();

        assertThat(pdf).hasStatusOk().hasContentType(MediaType.APPLICATION_PDF);
        assertThat(pdf.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.PORTRAIT_PDF);
        assertThat(ContentDisposition.parse(pdf.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                        .getFilename())
                .isEqualTo("Marche - Trompette Sib 2 (vertical).pdf");
        MvcTestResult landscape = mvc.get()
                .uri(ApiPaths.PARTS + "/" + part + "/pdf?orientation=landscape")
                .cookie(paul)
                .exchange();
        assertThat(landscape.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.LANDSCAPE_PDF);
        assertThat(ContentDisposition.parse(landscape.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                        .getFilename())
                .isEqualTo("Marche - Trompette Sib 2 (horizontal).pdf");
        assertThat(mvc.get().uri(ApiPaths.PARTS + "/" + part + "/musicxml").cookie(paul))
                .hasStatusOk()
                .bodyText()
                .contains("<work-title>Marche</work-title>", "<creator type=\"composer\">Anonyme</creator>");
    }

    @Test
    void les_parties_d_un_morceau_se_telechargent_en_une_archive() throws Exception {
        String piece = read(publish(lea, graved(lea, "Marche", "trompette-sib", 1, "Trompette Sib 1")), "$.pieceId");
        publish(lea, graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2"));
        publish(lea, graved(lea, "Marche", "clarinette-sib", 1, "Clarinette Sib 1"));

        assertThat(archived(piece, ""))
                .containsExactly(
                        "Marche - Clarinette Sib 1 (vertical).pdf",
                        "Marche - Clarinette Sib 1 (horizontal).pdf",
                        "Marche - Trompette Sib 1 (vertical).pdf",
                        "Marche - Trompette Sib 1 (horizontal).pdf",
                        "Marche - Trompette Sib 2 (vertical).pdf",
                        "Marche - Trompette Sib 2 (horizontal).pdf");
        assertThat(archived(piece, "?instrument=trompette-sib&orientation=landscape"))
                .containsExactly(
                        "Marche - Trompette Sib 1 (horizontal).pdf", "Marche - Trompette Sib 2 (horizontal).pdf");
        assertThat(mvc.get().uri(archiveOf(piece) + "?instrument=tuba").cookie(lea))
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri(archiveOf(piece))).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void un_nom_de_fichier_ne_contient_ni_barre_oblique_ni_accent_perdu() {
        String part = read(publish(lea, graved(lea, "Été / Hiver", "cor-fa", 1, "Cor Fa 1")), "$.id");

        MvcTestResult pdf =
                mvc.get().uri(ApiPaths.PARTS + "/" + part + "/pdf").cookie(lea).exchange();

        assertThat(ContentDisposition.parse(pdf.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                        .getFilename())
                .isEqualTo("Été _ Hiver - Cor Fa 1 (vertical).pdf");
    }

    @Test
    void un_fichier_disparu_du_volume_est_signale() throws Exception {
        UUID job = graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2");
        String part = read(publish(lea, job), "$.id");
        Files.delete(fixtures.storage("results/" + job + "/partie-portrait.pdf"));

        assertThat(mvc.get().uri(ApiPaths.PARTS + "/" + part + "/pdf").cookie(lea))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo("Ce fichier n'est plus disponible.");
    }

    @Test
    void seul_un_administrateur_retire_une_partie() {
        String part = read(publish(lea, graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2")), "$.id");

        assertThat(mvc.delete().uri(ApiPaths.PARTS + "/" + part).cookie(lea).with(xsrf()))
                .hasStatus(HttpStatus.FORBIDDEN);
    }

    @Test
    void le_morceau_disparait_avec_sa_derniere_partie() {
        Cookie admin = sessionFor(fixtures.admin("chef@fanfare.test"));
        MvcTestResult first = publish(lea, graved(lea, "Marche", "trompette-sib", 1, "Trompette Sib 1"));
        String second = read(publish(lea, graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2")), "$.id");
        String piece = read(first, "$.pieceId");

        assertThat(mvc.delete()
                        .uri(ApiPaths.PARTS + "/" + read(first, "$.id"))
                        .cookie(admin)
                        .with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.get().uri(ApiPaths.PIECES + "/" + piece).cookie(lea))
                .bodyJson()
                .extractingPath("$.parts[*].id")
                .asArray()
                .containsExactly(second);

        mvc.delete()
                .uri(ApiPaths.PARTS + "/" + second)
                .cookie(admin)
                .with(xsrf())
                .exchange();
        assertThat(mvc.get().uri(ApiPaths.PIECES + "/" + piece).cookie(lea)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(search("")).isEmpty();
    }

    @Test
    void un_morceau_ou_une_partie_inconnus_sont_introuvables() {
        assertThat(mvc.get().uri(ApiPaths.PIECES + "/" + UUID.randomUUID()).cookie(lea))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(CatalogueService.PIECE_NOT_FOUND);
        assertThat(mvc.get()
                        .uri(ApiPaths.PARTS + "/" + UUID.randomUUID() + "/pdf")
                        .cookie(lea))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(CatalogueService.PART_NOT_FOUND);
    }

    @Test
    void le_catalogue_n_est_jamais_accessible_sans_connexion() {
        String part = read(publish(lea, graved(lea, "Marche", "trompette-sib", 2, "Trompette Sib 2")), "$.id");

        assertThat(mvc.get().uri(ApiPaths.PIECES)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri(ApiPaths.PARTS + "/" + part + "/pdf")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    private static String archiveOf(String piece) {
        return ApiPaths.PIECES + "/" + piece + "/archive";
    }

    /** Noms des fichiers de l'archive d'un morceau, dans leur ordre. */
    private List<String> archived(String piece, String query) throws IOException {
        MvcTestResult archive =
                mvc.get().uri(archiveOf(piece) + query).cookie(lea).exchange();
        assertThat(archive).hasStatusOk().hasContentType("application/zip");
        List<String> names = new ArrayList<>();
        try (ZipInputStream zip = new ZipInputStream(
                new ByteArrayInputStream(archive.getResponse().getContentAsByteArray()))) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                names.add(entry.getName());
            }
        }
        return names;
    }

    /** Dépôt traité par le worker, avec l'en-tête qu'il a gravé ; compositeur « Anonyme ». */
    private UUID graved(Cookie session, String title, String instrument, int pupitre, String label) {
        return graved(session, title, "Anonyme", instrument, pupitre, label);
    }

    /** @param composer compositeur lu par le worker, {@code null} s'il ne l'a pas trouvé */
    private UUID graved(
            Cookie session, String title, @Nullable String composer, String instrument, int pupitre, String label) {
        UUID job = submitted(session, Map.of());
        fixtures.succeed(
                job,
                metadata -> metadata.put("title", title)
                        .put("composer", composer)
                        .put("instrument", instrument)
                        .put("pupitre", pupitre)
                        .put("part_label", label));
        return job;
    }

    private List<String> search(String query) {
        return read(mvc.get().uri(ApiPaths.PIECES).param("q", query).cookie(lea).exchange(), "$[*].title");
    }
}
