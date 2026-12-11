package fr.byj6n.partitions.security;

import java.time.Clock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class ExpiredTokenPurge {

    private final OneTimeTokenRepository tokens;
    private final Clock clock;

    ExpiredTokenPurge(OneTimeTokenRepository tokens, Clock clock) {
        this.tokens = tokens;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT1M")
    void purge() {
        tokens.deleteExpired(clock.instant());
    }
}
