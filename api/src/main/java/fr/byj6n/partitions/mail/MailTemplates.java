package fr.byj6n.partitions.mail;

import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.config.FrontPages;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriComponentsBuilder;

/** Textes des e-mails et liens vers l'interface. */
@Component
public class MailTemplates {

    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.FRENCH);

    private final AppProperties properties;

    MailTemplates(AppProperties properties) {
        this.properties = properties;
    }

    public Mail magicLink(String email, String displayName, String token) {
        String body = """
                Bonjour %s,

                Voici votre lien de connexion à %s :

                %s

                Il est valable %s et ne sert qu'une fois.
                Si vous n'avez rien demandé, ignorez simplement ce message.
                """.formatted(
                        displayName,
                        properties.name(),
                        link(FrontPages.LOGIN, token),
                        describe(properties.magicLink().ttl()));
        return new Mail(email, "Votre lien de connexion — " + properties.name(), body);
    }

    public Mail invitation(String email, String inviterName, String token, Instant expiresAt) {
        String body = """
                Bonjour,

                %s vous invite à rejoindre %s, le catalogue de partitions réservé aux membres.

                Pour créer votre compte, ouvrez ce lien :

                %s

                L'invitation est valable jusqu'au %s.
                """.formatted(
                        inviterName,
                        properties.name(),
                        link(FrontPages.INVITATION, token),
                        DATE.format(expiresAt.atZone(properties.timeZone())));
        return new Mail(email, inviterName + " vous invite sur " + properties.name(), body);
    }

    private String link(String page, String token) {
        return UriComponentsBuilder.fromUri(properties.baseUrl())
                .path(page)
                .queryParam("token", token)
                .build()
                .toUriString();
    }

    static String describe(Duration duration) {
        long minutes = duration.toMinutes();
        if (minutes < 60 || minutes % 60 != 0) {
            return plural(minutes, "minute");
        }
        return plural(minutes / 60, "heure");
    }

    private static String plural(long count, String unit) {
        return count + " " + unit + (count > 1 ? "s" : "");
    }
}
