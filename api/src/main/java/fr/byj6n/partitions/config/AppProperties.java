package fr.byj6n.partitions.config;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import java.net.URI;
import java.nio.file.Path;
import java.time.Duration;
import java.time.ZoneId;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Réglages métier de l'API (préfixe {@code app}).
 *
 * @param name nom du site, repris dans les e-mails
 * @param baseUrl adresse publique de l'interface, pour les liens envoyés par e-mail
 * @param storageRoot racine du volume partagé avec le worker
 * @param adminEmail premier administrateur, créé au démarrage s'il n'existe pas
 * @param timeZone fuseau des dates affichées dans les e-mails
 */
@Validated
@ConfigurationProperties("app")
public record AppProperties(
        @DefaultValue("Partitions de la BAZ") @NotBlank String name,
        @NotNull URI baseUrl,
        @NotNull Path storageRoot,
        @Nullable @Email String adminEmail,
        @DefaultValue("Europe/Paris") ZoneId timeZone,
        @DefaultValue @Valid Mail mail,
        @DefaultValue @Valid MagicLink magicLink,
        @DefaultValue @Valid Invitation invitation,
        @DefaultValue @Valid PublicJobs publicJobs) {

    /**
     * @param from expéditeur des e-mails
     * @param async envoi en arrière-plan : la réponse ne trahit pas l'existence d'un compte
     * @param finishedJobsEvery intervalle de recherche des traitements terminés à annoncer par e-mail
     */
    public record Mail(
            @DefaultValue("partitions@localhost") @Email String from,
            @DefaultValue("true") boolean async,
            @DefaultValue("PT15S") Duration finishedJobsEvery) {}

    /**
     * @param ttl durée de validité d'un lien de connexion
     * @param maxRequestsPerEmail demandes de lien autorisées pour une adresse e-mail sur {@code window}
     * @param maxRequestsPerAddress demandes autorisées depuis une adresse IP sur {@code window} : plus
     *     large, car toute la BAZ partage l'IP du Wi-Fi de la salle de répétition
     */
    public record MagicLink(
            @DefaultValue("15m") Duration ttl,
            @DefaultValue("5") @Positive int maxRequestsPerEmail,
            @DefaultValue("30") @Positive int maxRequestsPerAddress,
            @DefaultValue("15m") Duration window) {}

    /** @param ttl durée de validité d'une invitation */
    public record Invitation(@DefaultValue("7d") Duration ttl) {}

    /**
     * Essai sans compte, ouvert à tous : limites qui protègent la file des membres.
     *
     * @param maxPerAddress essais autorisés depuis une adresse IP sur {@code window} ; 0 ferme l'essai
     * @param maxEngravingsPerAddress regravures d'essais autorisées depuis une adresse IP sur {@code window}
     * @param maxWaiting essais en attente ou en cours au-delà desquels le service est saturé
     * @param retention durée de conservation après la fin du traitement, puis tout est effacé
     */
    public record PublicJobs(
            @DefaultValue("10") @PositiveOrZero int maxPerAddress,
            @DefaultValue("24h") Duration window,
            @DefaultValue("5") @Positive int maxWaiting,
            @DefaultValue("24h") Duration retention,
            @DefaultValue("30") @PositiveOrZero int maxEngravingsPerAddress) {}
}
