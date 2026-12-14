package fr.byj6n.partitions.mail;

import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.config.FrontPages;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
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

    /** Compte supprimé par un administrateur, nommé pour qu'on sache à qui s'adresser. */
    public Mail accountDeleted(String email, String displayName, String deletedBy) {
        String body = """
                Bonjour %s,

                %s a supprimé votre compte sur %s : vous ne pouvez plus vous y connecter.

                Les partitions que vous avez déposées restent à l'orchestre.
                Si c'est une erreur, demandez une nouvelle invitation à %s.
                """.formatted(displayName, deletedBy, properties.name(), deletedBy);
        return new Mail(email, "Votre compte a été supprimé — " + properties.name(), body);
    }

    /** Partie prête annoncée par e-mail, à relire si la reconnaissance a signalé des passages douteux. */
    public record ReadyPart(String label, boolean needsReview) {}

    /**
     * Traitement réussi : la partie, ou les parties tirées du fichier déposé, dans leur ordre.
     *
     * @param job traitement de la première partie, dont la page mène aux suivantes
     */
    public Mail jobReady(String email, String displayName, String title, List<ReadyPart> parts, UUID job) {
        boolean several = parts.size() > 1;
        String announce = several
                ? "Votre fichier « %s » a été découpé en %d parties :\n\n%s"
                        .formatted(
                                title,
                                parts.size(),
                                parts.stream()
                                        .map(part -> "- " + part.label() + review(part, " (à relire)"))
                                        .collect(Collectors.joining("\n")))
                : "Votre partition « %s » (%s) est prête.%s"
                        .formatted(
                                title,
                                parts.getFirst().label(),
                                review(parts.getFirst(), "\nLa reconnaissance a signalé des passages à relire."));
        String body = """
                Bonjour %s,

                %s

                Relisez-%s, puis publiez-%s au catalogue :

                %s
                """.formatted(
                displayName, announce, several ? "les" : "la", several ? "les" : "la", page(FrontPages.DEPOSITS + job));
        String subject = several
                ? "« %s » : %d parties prêtes".formatted(title, parts.size())
                : "« %s » est prête".formatted(title);
        return new Mail(email, subject + " — " + properties.name(), body);
    }

    /** Traitement en échec définitif, avec le message destiné au musicien. */
    public Mail jobFailed(String email, String displayName, String filename, @Nullable String error, UUID job) {
        String body = """
                Bonjour %s,

                Le traitement de « %s » n'a pas abouti :

                %s

                Le détail est sur la page du dépôt :

                %s
                """.formatted(
                        displayName,
                        filename,
                        error == null ? "La reconnaissance a échoué." : error,
                        page(FrontPages.DEPOSITS + job));
        return new Mail(email, "Échec du traitement de « %s » — %s".formatted(filename, properties.name()), body);
    }

    private static String review(ReadyPart part, String mention) {
        return part.needsReview() ? mention : "";
    }

    private String page(String path) {
        return UriComponentsBuilder.fromUri(properties.baseUrl())
                .path(path)
                .build()
                .toUriString();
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
