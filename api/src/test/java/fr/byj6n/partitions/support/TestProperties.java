package fr.byj6n.partitions.support;

import fr.byj6n.partitions.config.AppProperties;
import java.net.URI;
import java.nio.file.Path;
import java.time.Duration;
import java.time.ZoneId;

/** Configuration de l'application pour les tests unitaires, avec les valeurs par défaut. */
public final class TestProperties {

    private TestProperties() {}

    public static AppProperties withStorage(Path storageRoot) {
        return new AppProperties(
                "Partitions de la BAZ",
                URI.create("https://partitions.test"),
                storageRoot,
                null,
                ZoneId.of("Europe/Paris"),
                new AppProperties.Mail("partitions@fanfare.test", false, Duration.ofSeconds(15)),
                new AppProperties.MagicLink(Duration.ofMinutes(15), 5, 30, Duration.ofMinutes(15)),
                new AppProperties.Invitation(Duration.ofDays(7)),
                new AppProperties.PublicJobs(10, Duration.ofHours(24), 5, Duration.ofHours(24), 30));
    }

    public static AppProperties defaults() {
        return withStorage(Path.of("/data"));
    }
}
