package fr.byj6n.partitions.invitation;

import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.mail.MailTemplates;
import fr.byj6n.partitions.mail.Mailer;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.MemberService;
import fr.byj6n.partitions.member.Role;
import fr.byj6n.partitions.security.SecretToken;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.mail.MailException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class InvitationService {

    static final String INVALID = "Cette invitation n'est plus valable : demandez-en une nouvelle.";
    static final String NOT_FOUND = "Cette invitation n'existe pas.";
    static final String MAIL_FAILED =
            "L'e-mail d'invitation n'a pas pu être envoyé : vérifiez l'adresse ou réessayez plus tard.";

    private final InvitationRepository invitations;
    private final MemberService members;
    private final MailTemplates templates;
    private final Mailer mailer;
    private final AppProperties properties;
    private final Clock clock;

    InvitationService(
            InvitationRepository invitations,
            MemberService members,
            MailTemplates templates,
            Mailer mailer,
            AppProperties properties,
            Clock clock) {
        this.invitations = invitations;
        this.members = members;
        this.templates = templates;
        this.mailer = mailer;
        this.properties = properties;
        this.clock = clock;
    }

    /** Remplace une éventuelle invitation en attente ; l'e-mail part avant la validation. */
    @Transactional
    public InvitationDto invite(MemberIdentity inviter, CreateInvitationRequest request) {
        String email = Texts.email(request.email());
        if (members.exists(email)) {
            throw ApiException.conflict(MemberService.ALREADY_MEMBER);
        }
        invitations.deletePending(email);
        Instant now = clock.instant();
        SecretToken token = SecretToken.generate();
        Invitation invitation = invitations.saveAndFlush(new Invitation(
                email,
                Objects.requireNonNullElse(request.role(), Role.MUSICIAN),
                token.hash(),
                inviter.id(),
                now,
                now.plus(properties.invitation().ttl())));
        try {
            mailer.send(templates.invitation(email, inviter.displayName(), token.value(), invitation.getExpiresAt()));
        } catch (MailException exception) {
            throw ApiException.badGateway(MAIL_FAILED);
        }
        return InvitationDto.from(invitation);
    }

    public List<InvitationDto> pending() {
        return invitations.findPending(clock.instant()).stream()
                .map(InvitationDto::from)
                .toList();
    }

    @Transactional
    public void revoke(UUID id) {
        Invitation invitation = invitations.findById(id).orElseThrow(() -> ApiException.notFound(NOT_FOUND));
        invitations.delete(invitation);
    }

    public InvitationPreview preview(String token) {
        return new InvitationPreview(
                findPending(token, invitations::findByTokenHash).getEmail());
    }

    /** Crée le compte de la personne invitée ; son adresse est prouvée par le lien reçu. */
    @Transactional
    public MemberIdentity accept(AcceptInvitationRequest request) {
        Invitation invitation = findPending(request.token(), invitations::findLockedByTokenHash);
        MemberIdentity member = members.create(
                invitation.getEmail(),
                Objects.requireNonNull(Texts.clean(request.displayName())),
                invitation.getRole());
        invitation.accept(clock.instant());
        return member;
    }

    @Scheduled(fixedDelayString = "PT6H", initialDelayString = "PT1M")
    @Transactional
    public void purgeExpired() {
        invitations.deleteExpired(clock.instant());
    }

    private Invitation findPending(String token, Function<byte[], Optional<Invitation>> lookup) {
        return lookup.apply(SecretToken.hash(token))
                .filter(invitation -> invitation.isPending(clock.instant()))
                .orElseThrow(() -> ApiException.gone(INVALID));
    }
}
