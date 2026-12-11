package fr.byj6n.partitions.security;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.support.MutableClock;
import java.time.Duration;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class FixedWindowRateLimiterTest {

    private final MutableClock clock = new MutableClock();
    private final FixedWindowRateLimiter limiter = new FixedWindowRateLimiter(3, Duration.ofMinutes(15), clock);

    @Test
    void la_limite_s_applique_dans_la_fenetre() {
        assertThat(IntStream.range(0, 4).mapToObj(i -> limiter.tryAcquire("lea")))
                .containsExactly(true, true, true, false);
    }

    @Test
    void la_fenetre_suivante_repart_de_zero() {
        IntStream.range(0, 4).forEach(i -> limiter.tryAcquire("lea"));
        clock.advance(Duration.ofMinutes(15));

        assertThat(limiter.tryAcquire("lea")).isTrue();
    }

    @Test
    void la_fenetre_ne_glisse_pas_avec_les_essais_refuses() {
        IntStream.range(0, 3).forEach(i -> limiter.tryAcquire("lea"));
        clock.advance(Duration.ofMinutes(14));
        limiter.tryAcquire("lea");
        clock.advance(Duration.ofMinutes(1));

        assertThat(limiter.tryAcquire("lea")).isTrue();
    }

    @Test
    void chaque_cle_a_son_propre_compte() {
        IntStream.range(0, 3).forEach(i -> limiter.tryAcquire("lea"));

        assertThat(limiter.tryAcquire("paul")).isTrue();
        assertThat(limiter.tryAcquire("lea")).isFalse();
    }

    @Test
    void la_purge_des_fenetres_expirees_garde_les_comptes_en_cours() {
        IntStream.range(0, 10_001).forEach(i -> limiter.tryAcquire("ancienne-" + i));
        clock.advance(Duration.ofMinutes(15));
        IntStream.range(0, 3).forEach(i -> limiter.tryAcquire("lea"));

        assertThat(limiter.tryAcquire("lea")).isFalse();
    }
}
