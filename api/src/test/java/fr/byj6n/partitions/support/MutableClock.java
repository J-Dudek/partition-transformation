package fr.byj6n.partitions.support;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

/**
 * Horloge déterministe que les tests font avancer (expiration des liens et des invitations). Elle
 * part d'un instant fixe, à la microseconde comme PostgreSQL, et ne recule jamais : chaque test
 * commence un jour plus tard, quand fenêtres de limitation et jetons des tests précédents ont expiré.
 */
public class MutableClock extends Clock {

    private static final Instant ORIGIN = Instant.parse("2027-01-04T08:00:00Z");

    private Instant now = ORIGIN;

    @Override
    public ZoneId getZone() {
        return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
        return Clock.fixed(now, zone);
    }

    @Override
    public synchronized Instant instant() {
        return now;
    }

    public synchronized void advance(Duration duration) {
        now = now.plus(duration);
    }

    public synchronized void startNextTest() {
        now = now.plus(Duration.ofDays(1));
    }
}
