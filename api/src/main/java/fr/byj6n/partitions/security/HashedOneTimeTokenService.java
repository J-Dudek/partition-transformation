package fr.byj6n.partitions.security;

import fr.byj6n.partitions.member.MemberService;
import java.time.Clock;
import java.time.Instant;
import org.jspecify.annotations.Nullable;
import org.springframework.security.authentication.ott.DefaultOneTimeToken;
import org.springframework.security.authentication.ott.GenerateOneTimeTokenRequest;
import org.springframework.security.authentication.ott.OneTimeToken;
import org.springframework.security.authentication.ott.OneTimeTokenAuthenticationToken;
import org.springframework.security.authentication.ott.OneTimeTokenService;
import org.springframework.stereotype.Component;

/**
 * Jetons du lien magique : à usage unique, de courte durée, stockés hachés (contrairement au
 * {@code JdbcOneTimeTokenService} de Spring Security, qui les conserve en clair).
 */
@Component
class HashedOneTimeTokenService implements OneTimeTokenService {

    private final OneTimeTokenRepository tokens;
    private final MemberService members;
    private final Clock clock;

    HashedOneTimeTokenService(OneTimeTokenRepository tokens, MemberService members, Clock clock) {
        this.tokens = tokens;
        this.members = members;
        this.clock = clock;
    }

    /**
     * Seul un membre actif obtient un jeton enregistré. Une adresse inconnue reçoit un jeton jamais
     * stocké, donc inutilisable : la réponse est la même et la table ne se remplit pas.
     */
    @Override
    public OneTimeToken generate(GenerateOneTimeTokenRequest request) {
        SecretToken secret = SecretToken.generate();
        Instant expiresAt = clock.instant().plus(request.getExpiresIn());
        if (members.findActive(request.getUsername()).isPresent()) {
            tokens.save(secret.hash(), request.getUsername(), expiresAt);
        }
        return new DefaultOneTimeToken(secret.value(), request.getUsername(), expiresAt);
    }

    @Override
    public @Nullable OneTimeToken consume(OneTimeTokenAuthenticationToken authenticationToken) {
        String value = authenticationToken.getTokenValue();
        if (value == null || value.isBlank()) {
            return null;
        }
        Instant now = clock.instant();
        return tokens.consume(SecretToken.hash(value))
                .filter(token -> token.expiresAt().isAfter(now))
                .map(token -> new DefaultOneTimeToken(value, token.username(), token.expiresAt()))
                .orElse(null);
    }
}
