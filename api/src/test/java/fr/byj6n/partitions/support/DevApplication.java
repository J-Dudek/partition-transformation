package fr.byj6n.partitions.support;

import fr.byj6n.partitions.PartitionApiApplication;
import org.springframework.boot.SpringApplication;

/**
 * API de développement avec un PostgreSQL jetable : {@code ./mvnw spring-boot:test-run}. Les
 * e-mails partent vers le SMTP configuré (par défaut localhost:587).
 */
public final class DevApplication {

    private DevApplication() {}

    public static void main(String[] args) {
        SpringApplication.from(PartitionApiApplication::main)
                .with(TestcontainersConfiguration.class)
                .run(args);
    }
}
