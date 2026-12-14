package fr.byj6n.partitions.catalogue;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.support.ApiTest;
import jakarta.servlet.http.Cookie;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

/** V12 : les morceaux publiés en double, faute d'avoir reconnu un compositeur mal lu, sont regroupés. */
class PieceMergeMigrationTest extends ApiTest {

    private static final OffsetDateTime MORNING = OffsetDateTime.parse("2026-12-14T09:00:00Z");

    @Autowired
    private JdbcClient jdbc;

    private MemberIdentity lea;
    private Cookie session;
    private int minutes;

    @BeforeEach
    void signIn() {
        lea = fixtures.musician("lea@baz.test");
        session = sessionFor(lea);
    }

    @Test
    void la_migration_est_passee_au_demarrage() {
        assertThat(jdbc.sql("SELECT success FROM flyway_schema_history WHERE version = '12'")
                        .query(Boolean.class)
                        .single())
                .isTrue();
    }

    @Test
    void les_parties_d_un_doublon_rejoignent_le_morceau_le_plus_ancien() {
        UUID first = piece("Marche turque", "W. A. Mozart");
        UUID misread = piece("MARCHE TURQUE", "W. A. Mozarl");
        UUID beethoven = piece("Marche turque", "Ludwig van Beethoven");
        UUID unread = piece("Ave Maria", null);
        UUID schubert = piece("Ave Maria", "Franz Schubert");
        part(first);
        part(misread);
        part(misread);
        part(beethoven);
        part(unread);
        part(schubert);

        assertThat(V12__morceaux_regroupes.merge(jdbc)).isEqualTo(2);

        assertThat(jdbc.sql("SELECT id FROM piece").query(UUID.class).list())
                .containsExactlyInAnyOrder(first, beethoven, unread);
        assertThat(partsOf(first)).isEqualTo(3);
        assertThat(partsOf(beethoven)).isEqualTo(1);
        assertThat(partsOf(unread)).isEqualTo(2);
        assertThat(V12__morceaux_regroupes.merge(jdbc)).isZero();
    }

    /** Morceau publié une minute après le précédent. */
    private UUID piece(String title, @Nullable String composer) {
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO piece (id, title, composer, created_at, created_by) VALUES (?, ?, ?, ?, ?)")
                .params(id, title, composer, MORNING.plusMinutes(minutes++), lea.id())
                .update();
        return id;
    }

    private void part(UUID piece) {
        jdbc.sql("""
                INSERT INTO part (id, piece_id, job_id, label, created_by)
                VALUES (?, ?, ?, 'Clarinette Sib 1', ?)
                """)
                .params(UUID.randomUUID(), piece, submitted(session, Map.of()), lea.id())
                .update();
    }

    private int partsOf(UUID piece) {
        return jdbc.sql("SELECT count(*) FROM part WHERE piece_id = ?")
                .params(piece)
                .query(Integer.class)
                .single();
    }
}
