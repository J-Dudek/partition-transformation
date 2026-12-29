package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.instrument.InstrumentCatalogue;
import fr.byj6n.partitions.security.RateLimitFilter;
import fr.byj6n.partitions.security.SecretToken;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.Fixtures;
import jakarta.servlet.http.Cookie;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Essai sans compte : déposer, suivre, télécharger, puis tout disparaît 24 h après le traitement. */
class PublicJobTest extends ApiTest {

    private static final String VISITOR = "203.0.113.7";

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private JobService jobs;

    @Test
    void un_visiteur_depose_sans_compte_et_suit_son_essai_par_son_lien() {
        MvcTestResult created = submitPublic(VISITOR, SCORE, Map.of("title", " Marche ", "pupitre", "2"));

        assertThat(created).hasStatus(HttpStatus.CREATED);
        String token = read(created, "$.token");
        assertThat(created).hasHeader(HttpHeaders.LOCATION, ApiPaths.PUBLIC_JOBS + "/" + token);
        Map<String, Object> row = jdbc.sql("""
                SELECT submitted_by, public_token_hash, source_path, title FROM processing_job
                """).query().singleRow();
        assertThat(row.get("submitted_by")).isNull();
        assertThat((byte[]) row.get("public_token_hash")).isEqualTo(SecretToken.hash(token));
        assertThat(row).containsEntry("title", "Marche");
        assertThat(fixtures.storage((String) row.get("source_path"))).hasBinaryContent(SCORE);

        MvcTestResult job = mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token).exchange();
        assertThat(job).hasStatusOk();
        assertThat(job).bodyJson().extractingPath("$.status").isEqualTo("PENDING");
        assertThat(job).bodyJson().extractingPath("$.request.pupitre").isEqualTo(2);
        assertThat(job).bodyJson().extractingPath("$.expiresAt").isNull();
        assertThat(job).bodyJson().doesNotHavePath("$.id");
    }

    @Test
    void le_resultat_se_telecharge_jusqu_a_24_h_apres_le_traitement() {
        String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
        fixtures.succeed(fixtures.trialId(token));

        MvcTestResult job = mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token).exchange();
        assertThat(job).bodyJson().extractingPath("$.status").isEqualTo("SUCCEEDED");
        assertThat(job)
                .bodyJson()
                .extractingPath("$.result.engravings.landscape.pageCount")
                .isEqualTo(3);
        Instant finished = OffsetDateTime.parse(read(job, "$.finishedAt")).toInstant();
        Instant expires = OffsetDateTime.parse(read(job, "$.expiresAt")).toInstant();
        assertThat(Duration.between(finished, expires)).isEqualTo(Duration.ofHours(24));

        MvcTestResult pdf = mvc.get()
                .uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/pdf")
                .param("orientation", "landscape")
                .exchange();
        assertThat(pdf).hasStatusOk().hasContentType(MediaType.APPLICATION_PDF);
        assertThat(pdf.getResponse().getContentAsByteArray()).isEqualTo(Fixtures.LANDSCAPE_PDF);
        assertThat(ContentDisposition.parse(pdf.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
                        .getFilename())
                .isEqualTo("Marche - Trompette Sib 2 (horizontal).pdf");
        assertThat(mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/musicxml"))
                .hasStatusOk();
        MvcTestResult original = mvc.get()
                .uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/original/1")
                .exchange();
        assertThat(original).hasStatusOk().hasContentType(MediaType.IMAGE_JPEG);
        assertThat(original.getResponse().getContentAsByteArray())
                .isEqualTo(Fixtures.originalPage(fixtures.trialId(token), 1));

        clock.advance(Duration.ofHours(24));
        assertThat(mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/pdf")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/" + token + "/original/1"))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void un_lien_inconnu_ou_expire_est_introuvable() {
        assertThat(mvc.get()
                        .uri(ApiPaths.PUBLIC_JOBS + "/" + SecretToken.generate().value()))
                .hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.PUBLIC_NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.PUBLIC_JOBS + "/inconnu/pdf")).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void la_purge_efface_les_essais_traites_depuis_plus_de_24_h() {
        UUID expired = fixtures.trialId(read(submitPublic(VISITOR, SCORE, Map.of()), "$.token"));
        UUID recent = fixtures.trialId(read(submitPublic(VISITOR, SCORE, Map.of()), "$.token"));
        UUID waiting = fixtures.trialId(read(submitPublic(VISITOR, SCORE, Map.of()), "$.token"));
        Cookie lea = sessionFor(fixtures.musician("lea@fanfare.test"));
        UUID member = submitted(lea, Map.of());
        fixtures.succeed(expired);
        fixtures.fail(recent, "Aucune portée trouvée.");
        fixtures.succeed(member);
        finishedAgo(expired, Duration.ofHours(25));
        finishedAgo(recent, Duration.ofHours(23));
        finishedAgo(member, Duration.ofDays(30));

        jobs.purgeExpiredTrials();

        assertThat(remaining()).containsExactlyInAnyOrder(recent, waiting, member);
        assertThat(fixtures.storage("uploads/" + expired)).doesNotExist();
        assertThat(fixtures.storage("results/" + expired)).doesNotExist();
        assertThat(fixtures.storage("uploads/" + member)).exists();
    }

    @Test
    void dix_essais_par_jour_depuis_une_meme_adresse() {
        for (int trial = 0; trial < 10; trial++) {
            String token = read(submitPublic(VISITOR, SCORE, Map.of()), "$.token");
            fixtures.fail(fixtures.trialId(token), "Aucune portée trouvée.");
        }

        assertThat(submitPublic(VISITOR, SCORE, Map.of()))
                .hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(RateLimitFilter.TOO_MANY_PUBLIC_JOBS);
        assertThat(submitPublic("198.51.100.4", SCORE, Map.of())).hasStatus(HttpStatus.CREATED);
        clock.advance(Duration.ofHours(24));
        assertThat(submitPublic(VISITOR, SCORE, Map.of())).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void au_dela_de_cinq_essais_en_attente_le_service_est_sature_mais_pas_pour_les_membres() {
        for (int trial = 0; trial < 5; trial++) {
            assertThat(submitPublic("192.0.2." + trial, SCORE, Map.of())).hasStatus(HttpStatus.CREATED);
        }

        assertThat(submitPublic(VISITOR, SCORE, Map.of()))
                .hasStatus(HttpStatus.SERVICE_UNAVAILABLE)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(JobService.SATURATED);
        assertThat(submit(sessionFor(fixtures.musician("lea@fanfare.test")), SCORE, Map.of()))
                .hasStatus(HttpStatus.CREATED);
    }

    @Test
    void la_saisie_d_un_essai_est_controlee_comme_celle_d_un_depot() {
        assertThat(submitPublic(VISITOR, SCORE, Map.of("instrument", "kazoo")))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson()
                .extractingPath("$.detail")
                .isEqualTo(InstrumentCatalogue.UNKNOWN.formatted("kazoo"));
        assertThat(submitPublic(VISITOR, new byte[0], Map.of())).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(remaining()).isEmpty();
    }

    @Test
    void un_essai_reste_hors_de_portee_des_membres_et_du_catalogue() {
        UUID trial = fixtures.trialId(read(submitPublic(VISITOR, SCORE, Map.of()), "$.token"));
        fixtures.succeed(trial);
        Cookie admin = sessionFor(fixtures.admin("chef@fanfare.test"));

        assertThat(mvc.get().uri(ApiPaths.JOBS + "/" + trial).cookie(admin)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(publish(admin, trial)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.delete().uri(ApiPaths.JOBS + "/" + trial).cookie(admin).with(xsrf()))
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri(ApiPaths.JOBS).cookie(admin))
                .bodyJson()
                .extractingPath("$")
                .asArray()
                .isEmpty();
    }

    @Test
    void la_liste_des_instruments_sert_au_formulaire_d_essai() {
        assertThat(mvc.get().uri(ApiPaths.INSTRUMENTS)).hasStatusOk();
    }

    /** Fin du traitement par rapport à l'horloge des tests, que la purge consulte. */
    private void finishedAgo(UUID job, Duration age) {
        jdbc.sql("UPDATE processing_job SET finished_at = ? WHERE id = ?")
                .params(OffsetDateTime.ofInstant(clock.instant().minus(age), clock.getZone()), job)
                .update();
    }

    private List<UUID> remaining() {
        return jdbc.sql("SELECT id FROM processing_job").query(UUID.class).list();
    }
}
