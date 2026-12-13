package fr.byj6n.partitions.mail;

import fr.byj6n.partitions.config.AppProperties;
import java.util.concurrent.Executor;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
class MailConfig {

    /** En arrière-plan sur l'exécuteur de Spring Boot, ou directement si {@code app.mail.async=false}. */
    @Bean
    MailDispatcher mailDispatcher(
            Mailer mailer, @Qualifier("applicationTaskExecutor") Executor executor, AppProperties properties) {
        return new MailDispatcher(mailer, properties.mail().async() ? executor : Runnable::run);
    }
}
