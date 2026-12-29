package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.member.CurrentMember;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.storage.FileKind;
import fr.byj6n.partitions.storage.Orientation;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
class CatalogueController {

    private final CatalogueService catalogue;

    CatalogueController(CatalogueService catalogue) {
        this.catalogue = catalogue;
    }

    @PostMapping(ApiPaths.JOBS + "/{jobId}/publication")
    ResponseEntity<PartDto> publish(@CurrentMember MemberIdentity me, @PathVariable UUID jobId) {
        PartDto part = catalogue.publish(me, jobId);
        return ResponseEntity.created(URI.create(ApiPaths.PARTS + "/" + part.id()))
                .body(part);
    }

    /** Publie d'un coup les parties prêtes du fichier dont vient ce traitement. */
    @PostMapping(ApiPaths.JOBS + "/{jobId}/file/publication")
    List<PartDto> publishFile(@CurrentMember MemberIdentity me, @PathVariable UUID jobId) {
        return catalogue.publishFile(me, jobId);
    }

    @GetMapping(ApiPaths.PIECES)
    List<PieceSummary> search(@RequestParam(name = "q", required = false) @Nullable String query) {
        return catalogue.search(query);
    }

    @GetMapping(ApiPaths.PIECES + "/{id}")
    PieceDto piece(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        return catalogue.piece(me, id);
    }

    /** PDF des parties d'un morceau en ZIP : toutes ou celles d'un instrument, dans un sens ou les deux. */
    @GetMapping(ApiPaths.PIECES + "/{id}/archive")
    ResponseEntity<Resource> archive(
            @PathVariable UUID id,
            @RequestParam(required = false) @Nullable String instrument,
            @RequestParam(required = false) @Nullable Orientation orientation) {
        return catalogue.archive(id, instrument, orientation).toResponse();
    }

    /** PDF de la partie dans le sens choisi par le musicien (vertical par défaut). */
    @GetMapping(ApiPaths.PARTS + "/{id}/pdf")
    ResponseEntity<Resource> pdf(
            @PathVariable UUID id, @RequestParam(defaultValue = "portrait") Orientation orientation) {
        return catalogue.download(id, orientation.pdf()).toResponse();
    }

    @GetMapping(ApiPaths.PARTS + "/{id}/musicxml")
    ResponseEntity<Resource> musicxml(@PathVariable UUID id) {
        return catalogue.download(id, FileKind.MUSICXML).toResponse();
    }

    @DeleteMapping(ApiPaths.PARTS + "/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        catalogue.delete(id);
    }
}
