package fr.byj6n.partitions.security;

import fr.byj6n.partitions.mail.MailDispatcher;
import fr.byj6n.partitions.mail.MailTemplates;
import fr.byj6n.partitions.member.MemberService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.ott.OneTimeToken;
import org.springframework.security.web.authentication.ott.OneTimeTokenGenerationSuccessHandler;
import org.springframework.stereotype.Component;

/**
 * Envoie le lien magique aux seuls membres actifs. La réponse est toujours la même (202), et
 * l'envoi se fait en arrière-plan : impossible de deviner qui est inscrit.
 */
@Component
class MagicLinkMailer implements OneTimeTokenGenerationSuccessHandler {

    private final MemberService members;
    private final MailTemplates templates;
    private final MailDispatcher mails;

    MagicLinkMailer(MemberService members, MailTemplates templates, MailDispatcher mails) {
        this.members = members;
        this.templates = templates;
        this.mails = mails;
    }

    @Override
    public void handle(HttpServletRequest request, HttpServletResponse response, OneTimeToken token) {
        members.findActive(token.getUsername())
                .ifPresent(member -> mails.dispatch(
                        templates.magicLink(member.email(), member.displayName(), token.getTokenValue())));
        response.setStatus(HttpStatus.ACCEPTED.value());
    }
}
