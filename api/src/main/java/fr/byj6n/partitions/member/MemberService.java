package fr.byj6n.partitions.member;

import fr.byj6n.partitions.common.AfterCommit;
import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.instrument.Instrument;
import fr.byj6n.partitions.instrument.InstrumentCatalogue;
import fr.byj6n.partitions.mail.Mail;
import fr.byj6n.partitions.mail.MailDispatcher;
import fr.byj6n.partitions.mail.MailTemplates;
import java.time.Clock;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class MemberService {

    static final String NOT_FOUND = "Ce membre n'existe pas.";
    public static final String ALREADY_MEMBER = "Cette personne est déjà membre.";
    static final String SELF_UPDATE = "Vous ne pouvez pas modifier votre propre compte.";
    static final String SELF_DELETE = "Vous ne pouvez pas supprimer votre propre compte.";

    private final MemberRepository members;
    private final MemberSessions sessions;
    private final InstrumentCatalogue instruments;
    private final List<MemberHandover> handovers;
    private final MailTemplates templates;
    private final MailDispatcher mails;
    private final Clock clock;

    MemberService(
            MemberRepository members,
            MemberSessions sessions,
            InstrumentCatalogue instruments,
            List<MemberHandover> handovers,
            MailTemplates templates,
            MailDispatcher mails,
            Clock clock) {
        this.members = members;
        this.sessions = sessions;
        this.instruments = instruments;
        this.handovers = handovers;
        this.templates = templates;
        this.mails = mails;
        this.clock = clock;
    }

    /** Membre actif portant cette adresse (déjà normalisée). */
    public Optional<MemberIdentity> findActive(String email) {
        return members.findByEmailAndActiveTrue(email).map(MemberIdentity::from);
    }

    /** Membre encore actif, pour lui écrire. */
    public Optional<MemberIdentity> findActive(UUID id) {
        return members.findById(id).filter(Member::isActive).map(MemberIdentity::from);
    }

    /** Nom affiché de chacun de ces membres, actifs ou non. */
    public Map<UUID, String> displayNames(Collection<UUID> ids) {
        return members.findAllById(ids).stream().collect(Collectors.toMap(Member::getId, Member::getDisplayName));
    }

    public boolean exists(String email) {
        return members.existsByEmail(email);
    }

    public List<MemberDto> list() {
        return members.findAllByOrderByDisplayNameAsc().stream()
                .map(MemberDto::from)
                .toList();
    }

    public MemberDto get(UUID id) {
        return MemberDto.from(find(id));
    }

    @Transactional
    public MemberIdentity create(String email, String displayName, Role role) {
        if (members.existsByEmail(email)) {
            throw ApiException.conflict(ALREADY_MEMBER);
        }
        Member member = members.saveAndFlush(new Member(email, displayName, role, clock.instant()));
        return MemberIdentity.from(member);
    }

    @Transactional
    public MemberDto recordLogin(UUID id) {
        Member member = find(id);
        member.recordLogin(clock.instant());
        return MemberDto.from(member);
    }

    /** Instrument et pupitre que joue le membre, choisis par lui-même. */
    @Transactional
    public MemberDto chooseInstrument(MemberIdentity actor, InstrumentRequest request) {
        Instrument instrument = instruments.known(request.instrument());
        Member member = find(actor.id());
        member.chooseInstrument(instrument == null ? null : instrument.key(), request.pupitre());
        return MemberDto.from(member);
    }

    /** Un changement de rôle ou une désactivation ferme les sessions ouvertes du membre. */
    @Transactional
    public MemberDto update(MemberIdentity actor, UUID id, UpdateMemberRequest request) {
        if (actor.id().equals(id)) {
            throw ApiException.forbidden(SELF_UPDATE);
        }
        Member member = find(id);
        boolean changed = false;
        if (request.role() != null && request.role() != member.getRole()) {
            member.changeRole(request.role());
            changed = true;
        }
        if (request.active() != null && request.active() != member.isActive()) {
            member.changeActive(request.active());
            changed = true;
        }
        if (changed) {
            sessions.closeAll(member.getEmail());
        }
        return MemberDto.from(member);
    }

    /**
     * Supprime le compte et ferme ses sessions ; ses dépôts, ses parties publiées et ses invitations passent à
     * l'administrateur qui le supprime. Le membre en est prévenu par e-mail, une fois la suppression validée.
     */
    @Transactional
    public void delete(MemberIdentity actor, UUID id) {
        if (actor.id().equals(id)) {
            throw ApiException.forbidden(SELF_DELETE);
        }
        Member member = find(id);
        handovers.forEach(handover -> handover.handOver(id, actor.id()));
        members.delete(member);
        sessions.closeAll(member.getEmail());
        Mail mail = templates.accountDeleted(member.getEmail(), member.getDisplayName(), actor.displayName());
        AfterCommit.run(() -> mails.dispatch(mail));
    }

    private Member find(UUID id) {
        return members.findById(id).orElseThrow(() -> ApiException.notFound(NOT_FOUND));
    }
}
