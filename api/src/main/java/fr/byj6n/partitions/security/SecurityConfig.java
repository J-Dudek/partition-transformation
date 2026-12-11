package fr.byj6n.partitions.security;

import static fr.byj6n.partitions.config.ApiPaths.ENGRAVING;
import static fr.byj6n.partitions.config.ApiPaths.INSTRUMENTS;
import static fr.byj6n.partitions.config.ApiPaths.INVITATIONS;
import static fr.byj6n.partitions.config.ApiPaths.INVITATION_ACCEPT;
import static fr.byj6n.partitions.config.ApiPaths.INVITATION_PREVIEW;
import static fr.byj6n.partitions.config.ApiPaths.LOGIN;
import static fr.byj6n.partitions.config.ApiPaths.LOGOUT;
import static fr.byj6n.partitions.config.ApiPaths.MAGIC_LINK;
import static fr.byj6n.partitions.config.ApiPaths.MEMBERS;
import static fr.byj6n.partitions.config.ApiPaths.PARTS;
import static fr.byj6n.partitions.config.ApiPaths.PUBLIC_JOBS;

import fr.byj6n.partitions.common.ProblemResponses;
import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.config.FrontPages;
import fr.byj6n.partitions.member.Role;
import java.time.Clock;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.CsrfConfigurer;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler;
import org.springframework.security.web.authentication.ott.GenerateOneTimeTokenFilter;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

/**
 * Connexion par lien magique (One-Time Token Login), session persistée en base, CSRF par cookie
 * pour l'interface Angular. Le catalogue n'est jamais accessible sans être connecté.
 */
@Configuration(proxyBeanMethods = false)
class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            HashedOneTimeTokenService tokens,
            MagicLinkRequestResolver magicLinkRequests,
            MagicLinkMailer magicLinkMailer,
            LoginResponses responses,
            ProblemResponses problems,
            AppProperties properties,
            Clock clock)
            throws Exception {
        String admin = Role.ADMIN.name();
        return http.authorizeHttpRequests(
                        requests -> requests.requestMatchers(HttpMethod.POST, MAGIC_LINK, LOGIN, INVITATION_ACCEPT)
                                .permitAll()
                                .requestMatchers(HttpMethod.GET, INVITATION_PREVIEW, INSTRUMENTS, ENGRAVING)
                                .permitAll()
                                .requestMatchers(PUBLIC_JOBS, PUBLIC_JOBS + "/**")
                                .permitAll()
                                .requestMatchers("/actuator/health", "/error")
                                .permitAll()
                                .requestMatchers(MEMBERS + "/**", INVITATIONS + "/**")
                                .hasRole(admin)
                                .requestMatchers(HttpMethod.DELETE, PARTS + "/**")
                                .hasRole(admin)
                                .anyRequest()
                                .authenticated())
                .csrf(CsrfConfigurer::spa)
                .oneTimeTokenLogin(ott -> ott.tokenGeneratingUrl(MAGIC_LINK)
                        .generateRequestResolver(magicLinkRequests)
                        .tokenService(tokens)
                        .tokenGenerationSuccessHandler(magicLinkMailer)
                        .loginProcessingUrl(LOGIN)
                        .loginPage(FrontPages.LOGIN) // page de l'interface : pas de page par défaut
                        .showDefaultSubmitPage(false)
                        .successHandler(responses::loggedIn)
                        .failureHandler(responses::loginFailed))
                .logout(logout -> logout.logoutUrl(LOGOUT)
                        .logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT)))
                .exceptionHandling(errors -> errors.authenticationEntryPoint(responses::unauthenticated)
                        .accessDeniedHandler(responses::accessDenied))
                .requestCache(cache -> cache.requestCache(new NullRequestCache())) // aucune session anonyme
                .addFilterAfter(new CsrfCookieFilter(), CsrfFilter.class)
                .addFilterBefore(magicLinkRateLimit(properties, clock, problems), GenerateOneTimeTokenFilter.class)
                .addFilterBefore(publicJobRateLimit(properties, clock, problems), GenerateOneTimeTokenFilter.class)
                .addFilterBefore(
                        publicEngravingRateLimit(properties, clock, problems), GenerateOneTimeTokenFilter.class)
                .build();
    }

    /*
     * Filtres créés ici et non comme beans : Spring Boot les enregistrerait aussi pour le servlet.
     */

    /** Par adresse IP puis par e-mail : ni spam, ni table de jetons gonflée. */
    private static RateLimitFilter magicLinkRateLimit(
            AppProperties properties, Clock clock, ProblemResponses problems) {
        AppProperties.MagicLink settings = properties.magicLink();
        return new RateLimitFilter(
                PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, MAGIC_LINK),
                List.of(
                        RateLimitFilter.Limit.perAddress(
                                new FixedWindowRateLimiter(settings.maxRequestsPerAddress(), settings.window(), clock)),
                        new RateLimitFilter.Limit(
                                new FixedWindowRateLimiter(settings.maxRequestsPerEmail(), settings.window(), clock),
                                request ->
                                        Texts.email(request.getParameter(MagicLinkRequestResolver.EMAIL_PARAMETER)))),
                RateLimitFilter.TOO_MANY_MAGIC_LINKS,
                problems);
    }

    /** Essais sans compte, par adresse IP : le NAS traite une partition à la fois. */
    private static RateLimitFilter publicJobRateLimit(
            AppProperties properties, Clock clock, ProblemResponses problems) {
        AppProperties.PublicJobs settings = properties.publicJobs();
        return postsPerAddress(
                PUBLIC_JOBS,
                new FixedWindowRateLimiter(settings.maxPerAddress(), settings.window(), clock),
                RateLimitFilter.TOO_MANY_PUBLIC_JOBS,
                problems);
    }

    /** Regravures d'essais sans compte, par adresse IP : quelques secondes de worker chacune. */
    private static RateLimitFilter publicEngravingRateLimit(
            AppProperties properties, Clock clock, ProblemResponses problems) {
        AppProperties.PublicJobs settings = properties.publicJobs();
        return postsPerAddress(
                PUBLIC_JOBS + "/*/engraving",
                new FixedWindowRateLimiter(settings.maxEngravingsPerAddress(), settings.window(), clock),
                RateLimitFilter.TOO_MANY_ENGRAVINGS,
                problems);
    }

    private static RateLimitFilter postsPerAddress(
            String path, FixedWindowRateLimiter limiter, String message, ProblemResponses problems) {
        return new RateLimitFilter(
                PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, path),
                List.of(RateLimitFilter.Limit.perAddress(limiter)),
                message,
                problems);
    }
}
