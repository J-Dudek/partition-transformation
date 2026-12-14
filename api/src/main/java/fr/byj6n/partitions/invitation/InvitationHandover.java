package fr.byj6n.partitions.invitation;

import fr.byj6n.partitions.member.MemberHandover;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Les invitations envoyées par un membre supprimé restent valables, au nom de l'administrateur. */
@Component
class InvitationHandover implements MemberHandover {

    private final InvitationRepository invitations;

    InvitationHandover(InvitationRepository invitations) {
        this.invitations = invitations;
    }

    @Override
    public void handOver(UUID member, UUID heir) {
        invitations.reassign(member, heir);
    }
}
