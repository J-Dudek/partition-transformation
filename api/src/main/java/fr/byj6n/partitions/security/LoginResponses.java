package fr.byj6n.partitions.security;

import fr.byj6n.partitions.common.ProblemResponses;
import fr.byj6n.partitions.member.MemberService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.stereotype.Component;

/** Réponses JSON de la chaîne de sécurité, pour l'interface Angular (aucune redirection). */
@Component
class LoginResponses {

    static final String LINK_EXPIRED = "Ce lien de connexion n'est plus valable : demandez-en un nouveau.";
    static final String LOGIN_REQUIRED = "Connectez-vous pour accéder aux partitions.";
    static final String ADMIN_ONLY = "Cette action est réservée aux administrateurs.";
    static final String PAGE_EXPIRED = "La page a expiré : rechargez-la puis réessayez.";

    private final MemberService members;
    private final ProblemResponses problems;

    LoginResponses(MemberService members, ProblemResponses problems) {
        this.members = members;
        this.problems = problems;
    }

    /** Connexion réussie : renvoie le membre, comme {@code GET /api/me}. */
    void loggedIn(HttpServletRequest request, HttpServletResponse response, Authentication authentication)
            throws IOException {
        MemberPrincipal principal = (MemberPrincipal) authentication.getPrincipal();
        problems.writeJson(
                response,
                HttpStatus.OK,
                members.recordLogin(principal.identity().id()));
    }

    void loginFailed(HttpServletRequest request, HttpServletResponse response, AuthenticationException exception)
            throws IOException {
        problems.write(response, HttpStatus.UNAUTHORIZED, LINK_EXPIRED);
    }

    void unauthenticated(HttpServletRequest request, HttpServletResponse response, AuthenticationException exception)
            throws IOException {
        problems.write(response, HttpStatus.UNAUTHORIZED, LOGIN_REQUIRED);
    }

    void accessDenied(HttpServletRequest request, HttpServletResponse response, AccessDeniedException exception)
            throws IOException {
        problems.write(response, HttpStatus.FORBIDDEN, exception instanceof CsrfException ? PAGE_EXPIRED : ADMIN_ONLY);
    }
}
