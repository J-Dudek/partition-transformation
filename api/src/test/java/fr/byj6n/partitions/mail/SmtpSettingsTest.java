package fr.byj6n.partitions.mail;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.mail.autoconfigure.MailSenderAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.mail.javamail.JavaMailSenderImpl;

/** Variables {@code SMTP_*} lues par {@code application.yml}, telles que le déploiement les fournit. */
class SmtpSettingsTest {

    private final ApplicationContextRunner application = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withConfiguration(AutoConfigurations.of(MailSenderAutoConfiguration.class));

    @Test
    void par_defaut_la_connexion_est_chiffree_par_starttls_sur_le_port_587() {
        application.run(context -> {
            JavaMailSenderImpl sender = context.getBean(JavaMailSenderImpl.class);
            assertThat(sender.getPort()).isEqualTo(587);
            assertThat(sender.getJavaMailProperties())
                    .containsEntry("mail.smtp.starttls.enable", "true")
                    .containsEntry("mail.smtp.ssl.enable", "false");
        });
    }

    @Test
    void smtp_ssl_chiffre_des_la_connexion_comme_le_port_465_d_ovh() {
        application
                .withPropertyValues("SMTP_HOST=ssl0.ovh.net", "SMTP_PORT=465", "SMTP_SSL=true", "SMTP_STARTTLS=false")
                .run(context -> {
                    JavaMailSenderImpl sender = context.getBean(JavaMailSenderImpl.class);
                    assertThat(sender.getHost()).isEqualTo("ssl0.ovh.net");
                    assertThat(sender.getPort()).isEqualTo(465);
                    assertThat(sender.getJavaMailProperties())
                            .containsEntry("mail.smtp.ssl.enable", "true")
                            .containsEntry("mail.smtp.starttls.enable", "false");
                });
    }
}
