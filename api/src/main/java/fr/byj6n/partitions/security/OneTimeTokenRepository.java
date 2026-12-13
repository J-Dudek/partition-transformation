package fr.byj6n.partitions.security;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class OneTimeTokenRepository {

    /** Jeton consommé : il a été supprimé, qu'il soit encore valable ou non. */
    record ConsumedToken(String username, Instant expiresAt) {}

    private final JdbcClient jdbc;

    OneTimeTokenRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    void save(byte[] hash, String username, Instant expiresAt) {
        jdbc.sql("INSERT INTO one_time_token (token_hash, username, expires_at) VALUES (?, ?, ?)")
                .params(hash, username, utc(expiresAt))
                .update();
    }

    /** Suppression et lecture en une requête : deux connexions simultanées ne peuvent réussir. */
    Optional<ConsumedToken> consume(byte[] hash) {
        return jdbc.sql("DELETE FROM one_time_token WHERE token_hash = ? RETURNING username, expires_at")
                .param(hash)
                .query((row, index) -> new ConsumedToken(
                        row.getString("username"),
                        row.getObject("expires_at", OffsetDateTime.class).toInstant()))
                .optional();
    }

    int deleteExpired(Instant now) {
        return jdbc.sql("DELETE FROM one_time_token WHERE expires_at <= ?")
                .param(utc(now))
                .update();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
