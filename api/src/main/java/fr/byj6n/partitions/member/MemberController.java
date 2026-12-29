package fr.byj6n.partitions.member;

import fr.byj6n.partitions.config.ApiPaths;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
class MemberController {

    private final MemberService members;

    MemberController(MemberService members) {
        this.members = members;
    }

    @GetMapping(ApiPaths.ME)
    MemberDto me(@CurrentMember MemberIdentity me) {
        return members.get(me.id());
    }

    @PutMapping(ApiPaths.ME + "/instrument")
    MemberDto chooseInstrument(@CurrentMember MemberIdentity me, @Valid @RequestBody InstrumentRequest request) {
        return members.chooseInstrument(me, request);
    }

    @GetMapping(ApiPaths.MEMBERS)
    List<MemberDto> list() {
        return members.list();
    }

    @PatchMapping(ApiPaths.MEMBERS + "/{id}")
    MemberDto update(
            @CurrentMember MemberIdentity me, @PathVariable UUID id, @RequestBody UpdateMemberRequest request) {
        return members.update(me, id, request);
    }

    /** Supprime le compte, prévenu par e-mail ; ce qu'il a déposé passe à l'administrateur. */
    @DeleteMapping(ApiPaths.MEMBERS + "/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        members.delete(me, id);
    }
}
