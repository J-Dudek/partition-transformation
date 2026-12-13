package fr.byj6n.partitions.invitation;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.member.CurrentMember;
import fr.byj6n.partitions.member.MemberDto;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.MemberService;
import fr.byj6n.partitions.security.SessionLogin;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
class InvitationController {

    private final InvitationService invitations;
    private final MemberService members;
    private final SessionLogin sessionLogin;

    InvitationController(InvitationService invitations, MemberService members, SessionLogin sessionLogin) {
        this.invitations = invitations;
        this.members = members;
        this.sessionLogin = sessionLogin;
    }

    @PostMapping(ApiPaths.INVITATIONS)
    @ResponseStatus(HttpStatus.CREATED)
    InvitationDto invite(@CurrentMember MemberIdentity me, @Valid @RequestBody CreateInvitationRequest request) {
        return invitations.invite(me, request);
    }

    @GetMapping(ApiPaths.INVITATIONS)
    List<InvitationDto> pending() {
        return invitations.pending();
    }

    @DeleteMapping(ApiPaths.INVITATIONS + "/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(@PathVariable UUID id) {
        invitations.revoke(id);
    }

    @GetMapping(ApiPaths.INVITATION_PREVIEW)
    InvitationPreview preview(@RequestParam String token) {
        return invitations.preview(token);
    }

    /** Le compte est créé et la personne est connectée aussitôt. */
    @PostMapping(ApiPaths.INVITATION_ACCEPT)
    @ResponseStatus(HttpStatus.CREATED)
    MemberDto accept(
            @Valid @RequestBody AcceptInvitationRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        MemberIdentity member = invitations.accept(request);
        sessionLogin.logIn(member, httpRequest, httpResponse);
        return members.get(member.id());
    }
}
