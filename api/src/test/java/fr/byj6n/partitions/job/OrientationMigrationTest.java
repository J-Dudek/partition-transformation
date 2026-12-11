package fr.byj6n.partitions.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import fr.byj6n.partitions.support.TestcontainersConfiguration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * V5 : une base d'avant la gravure dans les deux sens (développement seulement, rien n'était
 * déployé). Chaque test part d'un schéma neuf arrêté en V4.
 */
@Testcontainers
class OrientationMigrationTest {

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(TestcontainersConfiguration.POSTGRES_IMAGE);

    private static final AtomicInteger SCHEMAS = new AtomicInteger();

    private final UUID member = UUID.randomUUID();
    private final UUID job = UUID.randomUUID();
    private PGSimpleDataSource dataSource;
    private JdbcClient jdbc;

    @BeforeEach
    void databaseBeforeV5() {
        String schema = "avant_v5_" + SCHEMAS.incrementAndGet();
        dataSource = new PGSimpleDataSource();
        dataSource.setUrl(POSTGRES.getJdbcUrl());
        dataSource.setUser(POSTGRES.getUsername());
        dataSource.setPassword(POSTGRES.getPassword());
        dataSource.setCurrentSchema(schema);
        jdbc = JdbcClient.create(dataSource);
        migrate("4");
        jdbc.sql("INSERT INTO member (id, email, display_name, role) VALUES (?, 'lea@fanfare.test', 'Léa', 'MUSICIAN')")
                .params(member)
                .update();
        jdbc.sql("""
                INSERT INTO processing_job (id, status, source_path, submitted_by, attempts, finished_at,
                                            pdf_path, musicxml_path, result)
                VALUES (?, 'SUCCEEDED', 'uploads/marche.png', ?, 1, now(),
                        'results/x/partie.pdf', 'results/x/partie.musicxml', '{"needs_review": false}')
                """).params(job, member).update();
    }

    @Test
    void un_traitement_reussi_non_publie_est_relance_pour_etre_grave_dans_les_deux_sens() {
        migrate("latest");

        Map<String, Object> row = jdbc.sql("SELECT * FROM processing_job WHERE id = ?")
                .params(job)
                .query()
                .singleRow();
        assertThat(row)
                .containsEntry("status", "PENDING")
                .containsEntry("attempts", 0)
                .containsEntry("portrait_pdf_path", null)
                .containsEntry("landscape_pdf_path", null)
                .containsEntry("musicxml_path", null)
                .containsEntry("result", null)
                .containsEntry("finished_at", null);
    }

    @Test
    void une_partie_deja_publiee_arrete_la_migration_avec_la_marche_a_suivre() {
        UUID piece = UUID.randomUUID();
        jdbc.sql("INSERT INTO piece (id, title, created_by) VALUES (?, 'Marche', ?)")
                .params(piece, member)
                .update();
        jdbc.sql("""
                INSERT INTO part (id, piece_id, job_id, label, page_count, created_by)
                VALUES (?, ?, ?, 'Trompette Sib 2', 1, ?)
                """).params(UUID.randomUUID(), piece, job, member).update();

        assertThatThrownBy(() -> migrate("latest"))
                .isInstanceOf(FlywayException.class)
                .hasMessageContaining("scripts/local.sh reset");
        assertThat(jdbc.sql("SELECT status FROM processing_job WHERE id = ?")
                        .params(job)
                        .query(String.class)
                        .single())
                .isEqualTo("SUCCEEDED");
    }

    private void migrate(String target) {
        Flyway.configure()
                .dataSource(dataSource)
                .schemas(dataSource.getCurrentSchema())
                .target(target)
                .load()
                .migrate();
    }
}
