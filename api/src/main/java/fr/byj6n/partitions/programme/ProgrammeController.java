package fr.byj6n.partitions.programme;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.member.CurrentMember;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.storage.Orientation;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ProgrammeController {

    private final ProgrammeService programmes;

    ProgrammeController(ProgrammeService programmes) {
        this.programmes = programmes;
    }

    @GetMapping(ApiPaths.PROGRAMMES)
    List<ProgrammeSummary> list() {
        return programmes.list();
    }

    @PostMapping(ApiPaths.PROGRAMMES)
    ResponseEntity<ProgrammeDto> create(
            @CurrentMember MemberIdentity me, @Valid @RequestBody ProgrammeRequest request) {
        ProgrammeDto programme = programmes.create(me, request);
        return ResponseEntity.created(URI.create(ApiPaths.PROGRAMMES + "/" + programme.id()))
                .body(programme);
    }

    /** Programme, avec la partie de chaque morceau pour l'instrument et la voix demandés. */
    @GetMapping(ApiPaths.PROGRAMMES + "/{id}")
    ProgrammeDto get(
            @CurrentMember MemberIdentity me,
            @PathVariable UUID id,
            @RequestParam(required = false) @Nullable String instrument,
            @RequestParam(required = false) @Nullable Integer pupitre) {
        return programmes.get(me, id, instrument, pupitre);
    }

    @PutMapping(ApiPaths.PROGRAMMES + "/{id}")
    ProgrammeDto update(
            @CurrentMember MemberIdentity me, @PathVariable UUID id, @Valid @RequestBody ProgrammeRequest request) {
        return programmes.update(me, id, request);
    }

    @DeleteMapping(ApiPaths.PROGRAMMES + "/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        programmes.delete(me, id);
    }

    /** Toutes les parties d'un musicien en un seul PDF, dans l'ordre du concert. */
    @GetMapping(ApiPaths.PROGRAMMES + "/{id}/pdf")
    ResponseEntity<Resource> pdf(
            @CurrentMember MemberIdentity me,
            @PathVariable UUID id,
            @RequestParam String instrument,
            @RequestParam(required = false) @Nullable Integer pupitre,
            @RequestParam(defaultValue = "portrait") Orientation orientation) {
        return programmes.booklet(me, id, instrument, pupitre, orientation).toResponse();
    }
}
