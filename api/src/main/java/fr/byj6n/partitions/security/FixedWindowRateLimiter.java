package fr.byj6n.partitions.security;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;

/** Au plus {@code limit} essais par clé et par fenêtre de temps ; en mémoire (une instance d'API). */
final class FixedWindowRateLimiter {

    private static final int PURGE_THRESHOLD = 10_000;

    private record Window(Instant start, int count) {}

    private final int limit;
    private final Duration window;
    private final Clock clock;
    private final ConcurrentHashMap<String, Window> windows = new ConcurrentHashMap<>();

    FixedWindowRateLimiter(int limit, Duration window, Clock clock) {
        this.limit = limit;
        this.window = window;
        this.clock = clock;
    }

    boolean tryAcquire(String key) {
        Instant now = clock.instant();
        if (windows.size() > PURGE_THRESHOLD) {
            windows.values().removeIf(current -> expired(current, now));
        }
        Window counted = windows.compute(
                key,
                (ignored, current) -> current == null || expired(current, now)
                        ? new Window(now, 1)
                        : new Window(current.start(), current.count() + 1));
        return counted.count() <= limit;
    }

    private boolean expired(Window current, Instant now) {
        return !now.isBefore(current.start().plus(window));
    }
}
