package fr.byj6n.partitions.security;

import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.config.AppProperties;
import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.Nullable;
import org.springframework.security.authentication.ott.GenerateOneTimeTokenRequest;
import org.springframework.security.web.authentication.ott.GenerateOneTimeTokenRequestResolver;
import org.springframework.stereotype.Component;

/** Lit l'adresse ({@code email}) d'une demande de lien ; sans adresse, la demande est refusée. */
@Component
class MagicLinkRequestResolver implements GenerateOneTimeTokenRequestResolver {

    static final String EMAIL_PARAMETER = "email";

    private final AppProperties properties;

    MagicLinkRequestResolver(AppProperties properties) {
        this.properties = properties;
    }

    @Override
    public @Nullable GenerateOneTimeTokenRequest resolve(HttpServletRequest request) {
        String email = Texts.email(request.getParameter(EMAIL_PARAMETER));
        return email.isEmpty()
                ? null
                : new GenerateOneTimeTokenRequest(email, properties.magicLink().ttl());
    }
}
