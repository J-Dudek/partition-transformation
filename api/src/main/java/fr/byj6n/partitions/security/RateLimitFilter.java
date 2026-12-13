package fr.byj6n.partitions.security;

import fr.byj6n.partitions.common.ProblemResponses;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import java.util.function.Function;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Refuse en 429 les requêtes visées dès qu'une de leurs limites est dépassée : chaque limite compte
 * les requêtes par clé (adresse IP, e-mail…), dans l'ordre donné.
 */
public final class RateLimitFilter extends OncePerRequestFilter {

    public static final String TOO_MANY_MAGIC_LINKS = "Trop de demandes : réessayez dans quelques minutes.";
    public static final String TOO_MANY_PUBLIC_JOBS =
            "Nombre d'essais atteint pour aujourd'hui depuis cette connexion : réessayez demain.";
    public static final String TOO_MANY_ENGRAVINGS =
            "Nombre de regravures atteint pour aujourd'hui depuis cette connexion : réessayez demain.";

    /** Une limite et la clé sous laquelle elle compte une requête. */
    record Limit(FixedWindowRateLimiter limiter, Function<HttpServletRequest, String> key) {

        static Limit perAddress(FixedWindowRateLimiter limiter) {
            return new Limit(limiter, HttpServletRequest::getRemoteAddr);
        }
    }

    private final RequestMatcher requests;
    private final List<Limit> limits;
    private final String message;
    private final ProblemResponses problems;

    RateLimitFilter(RequestMatcher requests, List<Limit> limits, String message, ProblemResponses problems) {
        this.requests = requests;
        this.limits = List.copyOf(limits);
        this.message = message;
        this.problems = problems;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !requests.matches(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (limits.stream()
                .allMatch(limit -> limit.limiter().tryAcquire(limit.key().apply(request)))) {
            chain.doFilter(request, response);
        } else {
            problems.write(response, HttpStatus.TOO_MANY_REQUESTS, message);
        }
    }
}
