package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.Fixtures;
import jakarta.servlet.http.Cookie;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

class JobSubmissionTest extends ApiTest {

    private static final Map<String, String> TRUMPET_2 = Map.of(
            "title", " Marche ",
            "composer", "Anonyme",
            "instrument", "trompette-sib",
            "pupitre", "2",
            "targetInstrument", "saxophone-alto",
            "octaveShift", "-1");

    @Autowired
    private JdbcClient jdbc;

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void le_depot_est_range_sur_le_volume_et_mis_en_file() throws Exception {
        MvcTestResult result = submit(lea, SCORE, TRUMPET_2);

        assertThat(result).hasStatus(HttpStatus.CREATED);
        UUID id = UUID.fromString(read(result, "$.id"));
        assertThat(result).hasHeader(HttpHeaders.LOCATION, ApiPaths.JOBS + "/" + id);
        assertThat(result).bodyJson().extractingPath("$.status").isEqualTo("PENDING");
        assertThat(result).bodyJson().extractingPath("$.request.title").isEqualTo("Marche");
        assertThat(result).bodyJson().extractingPath("$.originalFilename").isEqualTo("marche.pdf");
        Map<String, Object> row = jdbc.sql("""
                SELECT status, source_path, title, instrument, pupitre, target_instrument, octave_shift
                  FROM processing_job WHERE id = ?
                """).param(id).query().singleRow();
        assertThat(row)
                .containsEntry("status", "PENDING")
                .containsEntry("source_path", "uploads/" + id + "/depot")
                .containsEntry("title", "Marche")
                .containsEntry("instrument", "trompette-sib")
                .containsEntry("pupitre", 2)
                .containsEntry("target_instrument", "saxophone-alto")
                .containsEntry("octave_shift", -1);
        Path stored = fixtures.storage("uploads/" + id + "/depot");
        assertThat(stored).hasBinaryContent(SCORE);
        assertThat(Files.getPosixFilePermissions(stored))
                .extracting(Object::toString)
                .contains("OTHERS_READ");
    }

    @Test
    void les_champs_facultatifs_peuvent_etre_omis() {
        assertThat(submit(lea, SCORE, Map.of()))
                .hasStatus(HttpStatus.CREATED)
                .bodyJson()
                .extractingPath("$.request.octaveShift")
                .isEqualTo(0);
    }

    @Test
    void un_fichier_vide_est_refuse() {
        assertThat(submit(lea, new byte[0], Map.of()))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.EMPTY_FILE);
        assertThat(jdbc.sql("SELECT count(*) FROM processing_job")
                        .query(Long.class)
                        .single())
                .isZero();
    }

    @Test
    void un_instrument_inconnu_est_refuse() {
        assertThat(submit(lea, SCORE, Map.of("instrument", "kazoo")))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo("Instrument inconnu : kazoo.");
    }

    @Test
    void transposer_demande_l_instrument_d_origine() {
        assertThat(submit(lea, SCORE, Map.of("targetInstrument", "cor-fa")))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.TRANSPOSITION_NEEDS_SOURCE);
    }

    @Test
    void les_percussions_ne_se_transposent_pas() {
        assertThat(submit(lea, SCORE, Map.of("instrument", "percussions", "targetInstrument", "cor-fa")))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo("Percussions : partie impossible à transposer.");
    }

    @Test
    void pupitre_et_octave_sont_bornes() {
        MvcTestResult result = submit(lea, SCORE, Map.of("pupitre", "10", "octaveShift", "3"));

        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(result)
                .bodyJson()
                .extractingPath("$.errors.pupitre")
                .asString()
                .isNotBlank();
        assertThat(result)
                .bodyJson()
                .extractingPath("$.errors.octaveShift")
                .asString()
                .isNotBlank();
    }

    @Test
    void une_valeur_illisible_est_signalee_en_francais() {
        assertThat(submit(lea, SCORE, Map.of("pupitre", "deux")))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.errors.pupitre")
                .isEqualTo("Valeur invalide.");
    }

    @Test
    void chacun_voit_ses_depots_du_plus_recent_au_plus_ancien() {
        UUID first = submitted(lea, Map.of("title", "Premier"));
        clock.advance(Duration.ofMinutes(1));
        UUID second = submitted(lea, Map.of("title", "Second"));
        submitted(sessionFor(fixtures.musician("paul@fanfare.test")), Map.of("title", "Autre"));

        MvcTestResult list = mvc.get().uri(ApiPaths.JOBS).cookie(lea).exchange();

        assertThat(list)
                .bodyJson()
                .extractingPath("$[*].id")
                .asArray()
                .containsExactly(second.toString(), first.toString());
        assertThat(list)
                .bodyJson()
                .extractingPath("$[*].submitterName")
                .asArray()
                .containsExactly("lea", "lea");
    }

    @Test
    void un_administrateur_liste_les_depots_de_tous_les_membres_sans_les_essais() {
        UUID fromLea = submitted(lea, Map.of("title", "Premier"));
        clock.advance(Duration.ofMinutes(1));
        UUID fromPaul = submitted(sessionFor(fixtures.musician("paul@baz.test")), Map.of("title", "Second"));
        clock.advance(Duration.ofMinutes(1));
        assertThat(submitPublic("198.51.100.7", SCORE, Map.of())).hasStatus(HttpStatus.CREATED);
        Cookie admin = sessionFor(fixtures.admin("chef@baz.test"));

        MvcTestResult list = mvc.get().uri(ApiPaths.JOBS).cookie(admin).exchange();

        assertThat(list)
                .bodyJson()
                .extractingPath("$[*].id")
                .asArray()
                .containsExactly(fromPaul.toString(), fromLea.toString());
        assertThat(list)
                .bodyJson()
                .extractingPath("$[*].submitterName")
                .asArray()
                .containsExactly("paul", "lea");
    }

    @Test
    void le_depot_d_un_autre_musicien_est_introuvable() {
        UUID id = submitted(lea, TRUMPET_2);
        fixtures.succeed(id);
        Cookie paul = sessionFor(fixtures.musician("paul@fanfare.test"));

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(paul))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id + "/pdf").cookie(paul))
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id + "/original/1").cookie(paul))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void un_administrateur_voit_tous_les_depots() {
        UUID id = submitted(lea, TRUMPET_2);
        Cookie admin = sessionFor(fixtures.admin("chef@fanfare.test"));

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(admin))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.submitterName")
                .isEqualTo("lea");
    }

    @Test
    void le_resultat_du_worker_est_expose_au_musicien() {
        UUID id = submitted(lea, TRUMPET_2);
        fixtures.succeed(id);

        MvcTestResult job = mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea).exchange();

        assertThat(job).bodyJson().extractingPath("$.status").isEqualTo("SUCCEEDED");
        assertThat(job).bodyJson().extractingPath("$.result.metadata.partLabel").isEqualTo("Trompette Sib 2");
        assertThat(job)
                .bodyJson()
                .extractingPath("$.result.engravings.portrait.pageCount")
                .isEqualTo(2);
        assertThat(job)
                .bodyJson()
                .extractingPath("$.result.engravings.landscape.pageCount")
                .isEqualTo(3);
        assertThat(job).bodyJson().extractingPath("$.result.issues[0].code").isEqualTo("duree-mesure");
        assertThat(job).bodyJson().extractingPath("$.finishedAt").isNotNull();
        assertThat(job).bodyJson().extractingPath("$.partId").isNull();
    }

    @Test
    void le_pdf_produit_s_ouvre_dans_le_navigateur_sous_un_nom_parlant() {
        UUID id = submitted(lea, TRUMPET_2);
        fixtures.succeed(id);

        MvcTestResult pdf =
                mvc.get().uri(ApiPaths.JOBS + "/" + id + "/pdf").cookie(lea).exchange();

        assertThat(pdf).hasStatusOk().hasContentType(MediaType.APPLICATION_PDF);
        assertThat(pdf.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.PORTRAIT_PDF);
        ContentDisposition disposition =
                ContentDisposition.parse(pdf.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION));
        assertThat(disposition.isInline()).isTrue();
        assertThat(disposition.getFilename()).isEqualTo("Marche - Trompette Sib 2 (vertical).pdf");
        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id + "/musicxml").cookie(lea))
                .hasStatusOk()
                .hasContentType("application/vnd.recordare.musicxml+xml")
                .bodyText()
                .contains("<score-partwise>", "<work-title>Marche</work-title>");
    }

    @Test
    void chaque_page_de_l_original_s_affiche_a_cote_de_la_gravure() {
        UUID id = submitted(lea, TRUMPET_2);
        fixtures.succeed(id);

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea))
                .bodyJson()
                .extractingPath("$.result.originalPages")
                .isEqualTo(Fixtures.ORIGINAL_PAGES);
        MvcTestResult page = mvc.get()
                .uri(ApiPaths.JOBS + "/" + id + "/original/2")
                .cookie(lea)
                .exchange();
        assertThat(page).hasStatusOk().hasContentType(MediaType.IMAGE_JPEG);
        assertThat(page.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.originalPage(id, 2));
        assertThat(ContentDisposition.parse(page.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                        .getFilename())
                .isEqualTo("Marche - Trompette Sib 2 (original 2).jpg");
        for (int absent : new int[] {0, Fixtures.ORIGINAL_PAGES + 1}) {
            assertThat(mvc.get()
                            .uri(ApiPaths.JOBS + "/" + id + "/original/" + absent)
                            .cookie(lea))
                    .hasStatus(HttpStatus.NOT_FOUND)
                    .bodyJson()
                    .extractingPath("$.detail")
                    .isEqualTo(JobService.ORIGINAL_NOT_FOUND);
        }
    }

    @Test
    void le_pdf_horizontal_se_demande_par_l_orientation() {
        UUID id = submitted(lea, TRUMPET_2);
        fixtures.succeed(id);

        MvcTestResult pdf = mvc.get()
                .uri(ApiPaths.JOBS + "/" + id + "/pdf?orientation=landscape")
                .cookie(lea)
                .exchange();

        assertThat(pdf).hasStatusOk().hasContentType(MediaType.APPLICATION_PDF);
        assertThat(pdf.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.LANDSCAPE_PDF);
        assertThat(ContentDisposition.parse(pdf.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                        .getFilename())
                .isEqualTo("Marche - Trompette Sib 2 (horizontal).pdf");
        MvcTestResult portrait = mvc.get()
                .uri(ApiPaths.JOBS + "/" + id + "/pdf?orientation=portrait")
                .cookie(lea)
                .exchange();
        assertThat(portrait.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.PORTRAIT_PDF);
    }

    @Test
    void une_orientation_inconnue_est_refusee_en_francais() {
        UUID id = submitted(lea, TRUMPET_2);
        fixtures.succeed(id);

        assertThat(mvc.get()
                        .uri(ApiPaths.JOBS + "/" + id + "/pdf?orientation=oblique")
                        .cookie(lea))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo("Valeur invalide pour « orientation ».");
    }

    @Test
    void les_fichiers_ne_sont_disponibles_qu_une_fois_le_traitement_reussi() {
        UUID id = submitted(lea, TRUMPET_2);

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id + "/pdf").cookie(lea))
                .hasStatus(HttpStatus.CONFLICT)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.NOT_READY);
    }

    @Test
    void l_echec_est_explique_au_musicien() {
        UUID id = submitted(lea, TRUMPET_2);
        fixtures.fail(id, "La partition est illisible : essayez une photo plus nette.");

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + id).cookie(lea))
                .bodyJson()
                .extractingPath("$.errorMessage")
                .isEqualTo("La partition est illisible : essayez une photo plus nette.");
    }

    @Test
    void un_visiteur_ne_peut_rien_deposer() {
        assertThat(mvc.post().uri(ApiPaths.JOBS).with(xsrf())).hasStatus(HttpStatus.UNAUTHORIZED);
    }
}
