package fr.byj6n.partitions.programme;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.catalogue.CatalogueService;
import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.instrument.InstrumentCatalogue;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.Pdfs;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;
import org.apache.pdfbox.text.PDFTextStripper;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class ProgrammeTest extends ApiTest {

    private static final String FETE = "Fête de la musique";

    private MemberIdentity author;
    private Cookie lea;

    /** Morceau et dépôt de la partie qui l'a créé. */
    private record Published(String piece, UUID job) {}

    @BeforeEach
    void signIn() {
        author = fixtures.musician("lea@baz.test");
        lea = sessionFor(author);
    }

    @Test
    void un_programme_garde_ses_morceaux_dans_l_ordre_du_concert() {
        String marche = published("Marche", "trompette-sib", 1).piece();
        String valse = published("Valse", "trompette-sib", 1).piece();

        MvcTestResult created = create(FETE, "2027-06-21", valse, marche, valse);

        assertThat(created).hasStatus(HttpStatus.CREATED);
        String id = read(created, "$.id");
        assertThat(created).hasHeader(HttpHeaders.LOCATION, ApiPaths.PROGRAMMES + "/" + id);
        MvcTestResult read = get(lea, id);
        assertThat(read).bodyJson().extractingPath("$.name").isEqualTo(FETE);
        assertThat(read).bodyJson().extractingPath("$.date").isEqualTo("2027-06-21");
        assertThat(read).bodyJson().extractingPath("$.authorName").isEqualTo("lea");
        assertThat(titles(id)).containsExactly("Valse", "Marche");
    }

    @Test
    void la_liste_va_du_concert_le_plus_lointain_au_plus_ancien_apres_ceux_sans_date() {
        String marche = published("Marche", "trompette-sib", 1).piece();
        create("Carnaval", "2027-02-10", marche);
        create(FETE, "2027-06-21", marche);
        create("Répertoire", null);

        MvcTestResult list = mvc.get().uri(ApiPaths.PROGRAMMES).cookie(lea).exchange();

        assertThat(list)
                .bodyJson()
                .extractingPath("$[*].name")
                .asArray()
                .containsExactly("Répertoire", FETE, "Carnaval");
        assertThat(list).bodyJson().extractingPath("$[*].pieceCount").asArray().containsExactly(0, 1, 1);
    }

    @Test
    void chaque_morceau_montre_la_partie_du_musicien_ou_son_absence() {
        String marche = published("Marche", "trompette-sib", 2).piece();
        String valse = published("Valse", "clarinette-sib", 1).piece();
        String id = read(create(FETE, null, marche, valse), "$.id");

        MvcTestResult read = mvc.get()
                .uri(ApiPaths.PROGRAMMES + "/" + id + "?instrument=trompette-sib&pupitre=1")
                .cookie(lea)
                .exchange();

        assertThat(read).bodyJson().extractingPath("$.pieces[0].part.pupitre").isEqualTo(2);
        assertThat(read).bodyJson().extractingPath("$.pieces[1].part").isNull();
    }

    @Test
    void le_musicien_recoit_toutes_ses_parties_en_un_seul_pdf_avec_un_signet_par_morceau() throws IOException {
        String marche = published("Marche", "trompette-sib", 1).piece();
        String tango = published("Tango", "clarinette-sib", 1).piece();
        String valse = published("Valse", "trompette-sib", 1).piece();
        String id = read(create(FETE, null, valse, tango, marche), "$.id");

        MvcTestResult pdf = pdf(id, "instrument=trompette-sib&pupitre=1&orientation=portrait");

        assertThat(pdf).hasStatusOk().hasContentType(MediaType.APPLICATION_PDF);
        assertThat(ContentDisposition.parse(pdf.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                        .getFilename())
                .isEqualTo("Fête de la musique - Trompette Sib 1 (vertical).pdf");
        try (PDDocument document = Loader.loadPDF(pdf.getResponse().getContentAsByteArray())) {
            assertThat(document.getNumberOfPages()).isEqualTo(4);
            assertThat(document.getDocumentInformation().getTitle()).isEqualTo(FETE);
            assertThat(textOf(document, 1)).isEqualTo("Valse");
            assertThat(textOf(document, 3)).isEqualTo("Marche");
            List<String> bookmarks = new ArrayList<>();
            for (PDOutlineItem item :
                    document.getDocumentCatalog().getDocumentOutline().children()) {
                int page = document.getPages().indexOf(item.findDestinationPage(document)) + 1;
                bookmarks.add(item.getTitle() + " p. " + page);
            }
            assertThat(bookmarks).containsExactly("Valse p. 1", "Marche p. 3");
        }
    }

    @Test
    void pas_de_pdf_sans_partie_ni_sans_instrument_connu() {
        String id =
                read(create(FETE, null, published("Marche", "trompette-sib", 1).piece()), "$.id");

        assertProblem(pdf(id, "instrument=clarinette-sib"), HttpStatus.NOT_FOUND, ProgrammeService.NO_PART);
        assertProblem(pdf(id, "instrument="), HttpStatus.BAD_REQUEST, ProgrammeService.INSTRUMENT_REQUIRED);
        assertProblem(
                pdf(id, "instrument=vuvuzela"),
                HttpStatus.BAD_REQUEST,
                InstrumentCatalogue.UNKNOWN.formatted("vuvuzela"));
    }

    @Test
    void seuls_l_auteur_et_un_administrateur_le_modifient() {
        String marche = published("Marche", "trompette-sib", 1).piece();
        String valse = published("Valse", "trompette-sib", 1).piece();
        String id = read(create(FETE, null, marche, valse), "$.id");
        Cookie paul = sessionFor(fixtures.musician("paul@baz.test"));
        Cookie chef = sessionFor(fixtures.admin("chef@baz.test"));

        assertThat(get(paul, id)).bodyJson().extractingPath("$.editable").isEqualTo(false);
        assertProblem(update(paul, id, "Volé"), HttpStatus.FORBIDDEN, ProgrammeService.NOT_EDITABLE);
        assertProblem(delete(paul, id), HttpStatus.FORBIDDEN, ProgrammeService.NOT_EDITABLE);

        assertThat(update(lea, id, "Fête", valse, marche)).hasStatusOk();
        assertThat(titles(id)).containsExactly("Valse", "Marche");
        assertThat(get(chef, id)).bodyJson().extractingPath("$.editable").isEqualTo(true);
        assertThat(delete(chef, id)).hasStatus(HttpStatus.NO_CONTENT);
        assertProblem(get(lea, id), HttpStatus.NOT_FOUND, ProgrammeService.NOT_FOUND);
    }

    @Test
    void un_nom_vide_ou_un_morceau_inconnu_est_refuse() {
        assertThat(create(" ", null)).hasStatus(HttpStatus.BAD_REQUEST);
        assertProblem(
                create(FETE, null, UUID.randomUUID().toString()),
                HttpStatus.NOT_FOUND,
                CatalogueService.PIECE_NOT_FOUND);
    }

    @Test
    void un_morceau_retire_du_catalogue_quitte_le_programme_qui_reste_modifiable() {
        String marche = published("Marche", "trompette-sib", 1).piece();
        Published tango = published("Tango", "trompette-sib", 1);
        String valse = published("Valse", "trompette-sib", 1).piece();
        String id = read(create(FETE, null, marche, tango.piece(), valse), "$.id");
        Cookie chef = sessionFor(fixtures.admin("chef@baz.test"));
        String part = read(
                mvc.get()
                        .uri(ApiPaths.PIECES + "/" + tango.piece())
                        .cookie(chef)
                        .exchange(),
                "$.parts[0].id");

        assertThat(mvc.delete()
                        .uri(ApiPaths.PARTS + "/" + part)
                        .cookie(chef)
                        .with(xsrf())
                        .exchange())
                .hasStatus2xxSuccessful();

        assertThat(titles(id)).containsExactly("Marche", "Valse");
        assertThat(update(lea, id, FETE, valse, marche)).hasStatusOk();
        assertThat(titles(id)).containsExactly("Valse", "Marche");
    }

    @Test
    void un_morceau_renomme_comme_un_autre_est_suivi_par_les_programmes() {
        Published malLu = published("Marchc", "trompette-sib", 1);
        String valse = published("Valse", "trompette-sib", 1).piece();
        String marche = published("Marche", "clarinette-sib", 1).piece();
        String id = read(create(FETE, null, malLu.piece(), valse), "$.id");
        String both = read(create("Les deux", null, malLu.piece(), marche), "$.id");

        assertThat(mvc.put()
                        .uri(ApiPaths.JOBS + "/" + malLu.job() + "/header")
                        .cookie(lea)
                        .with(xsrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title": "Marche", "composer": "Anonyme", "instrument": "trompette-sib", "pupitre": 1}
                                """)
                        .exchange())
                .hasStatus2xxSuccessful();

        assertThat(titles(id)).containsExactly("Marche", "Valse");
        assertThat(titles(both)).containsExactly("Marche");
    }

    @Test
    void le_programme_d_un_membre_supprime_passe_a_l_administrateur() {
        String id = read(create(FETE, null), "$.id");
        Cookie chef = sessionFor(fixtures.admin("chef@baz.test"));

        assertThat(mvc.delete()
                        .uri(ApiPaths.MEMBERS + "/" + author.id())
                        .cookie(chef)
                        .with(xsrf())
                        .exchange())
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(get(chef, id)).bodyJson().extractingPath("$.authorName").isEqualTo("chef");
    }

    @Test
    void les_programmes_exigent_une_session() {
        assertThat(mvc.get().uri(ApiPaths.PROGRAMMES)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    /** Publie une partie dont le PDF, de deux pages, porte le titre. */
    private Published published(String title, String instrument, int pupitre) {
        UUID job = submitted(lea, Map.of());
        fixtures.succeed(
                job,
                metadata -> metadata.put("title", title)
                        .put("composer", "Anonyme")
                        .put("instrument", instrument)
                        .put("pupitre", pupitre));
        try {
            Files.write(fixtures.storage("results/" + job + "/partie-portrait.pdf"), Pdfs.a5(title, 2));
        } catch (IOException exception) {
            throw new AssertionError(exception);
        }
        return new Published(read(publish(lea, job), "$.pieceId"), job);
    }

    private MvcTestResult create(String name, @Nullable String date, String... pieces) {
        return mvc.post()
                .uri(ApiPaths.PROGRAMMES)
                .cookie(lea)
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(name, date, pieces))
                .exchange();
    }

    private MvcTestResult update(Cookie session, String id, String name, String... pieces) {
        return mvc.put()
                .uri(ApiPaths.PROGRAMMES + "/" + id)
                .cookie(session)
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(name, null, pieces))
                .exchange();
    }

    private static String body(String name, @Nullable String date, String... pieces) {
        String ids = Stream.of(pieces).map("\"%s\""::formatted).collect(Collectors.joining(","));
        return """
                {"name": "%s", "date": %s, "pieceIds": [%s]}
                """.formatted(name, date == null ? "null" : "\"" + date + "\"", ids);
    }

    private MvcTestResult delete(Cookie session, String id) {
        return mvc.delete()
                .uri(ApiPaths.PROGRAMMES + "/" + id)
                .cookie(session)
                .with(xsrf())
                .exchange();
    }

    private MvcTestResult get(Cookie session, String id) {
        return mvc.get().uri(ApiPaths.PROGRAMMES + "/" + id).cookie(session).exchange();
    }

    private MvcTestResult pdf(String id, String query) {
        return mvc.get()
                .uri(ApiPaths.PROGRAMMES + "/" + id + "/pdf?" + query)
                .cookie(lea)
                .exchange();
    }

    private List<String> titles(String id) {
        return read(get(lea, id), "$.pieces[*].title");
    }

    private static String textOf(PDDocument document, int page) throws IOException {
        PDFTextStripper stripper = new PDFTextStripper();
        stripper.setStartPage(page);
        stripper.setEndPage(page);
        return stripper.getText(document).strip();
    }

    private static void assertProblem(MvcTestResult result, HttpStatus status, String detail) {
        assertThat(result)
                .hasStatus(status)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(detail);
    }
}
