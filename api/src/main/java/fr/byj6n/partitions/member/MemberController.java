package fr.byj6n.partitions.member;

import fr.byj6n.partitions.config.ApiPaths;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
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

    @GetMapping(ApiPaths.MEMBERS)
    List<MemberDto> list() {
        return members.list();
    }

    @PatchMapping(ApiPaths.MEMBERS + "/{id}")
    MemberDto update(
            @CurrentMember MemberIdentity me, @PathVariable UUID id, @RequestBody UpdateMemberRequest request) {
        return members.update(me, id, request);
    }
}
