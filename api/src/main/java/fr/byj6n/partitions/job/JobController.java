package fr.byj6n.partitions.job;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.member.CurrentMember;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.storage.FileKind;
import fr.byj6n.partitions.storage.Orientation;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
class JobController {

    private final JobService jobs;

    JobController(JobService jobs) {
        this.jobs = jobs;
    }

    @PostMapping(path = ApiPaths.JOBS, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<JobDto> submit(
            @CurrentMember MemberIdentity me,
            @RequestPart("file") MultipartFile file,
            @Valid @ModelAttribute SubmitJobForm form) {
        JobDto job = jobs.submit(me, file, form);
        return ResponseEntity.created(URI.create(ApiPaths.JOBS + "/" + job.id()))
                .body(job);
    }

    @GetMapping(ApiPaths.JOBS)
    List<JobDto> recent(@CurrentMember MemberIdentity me) {
        return jobs.recent(me);
    }

    @GetMapping(ApiPaths.JOBS + "/{id}")
    JobDto get(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        return jobs.get(me, id);
    }

    /** Supprime un dépôt et ses fichiers (refusé pendant le traitement ou une fois publié). */
    @DeleteMapping(ApiPaths.JOBS + "/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        jobs.delete(me, id);
    }

    /** Supprime toutes les parties tirées du même fichier, et le fichier (aucune publiée ni en cours). */
    @DeleteMapping(ApiPaths.JOBS + "/{id}/file")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteFile(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        jobs.deleteFile(me, id);
    }

    /** PDF de chaque partie prête du même fichier, dans les deux sens, en une archive ZIP. */
    @GetMapping(ApiPaths.JOBS + "/{id}/file/archive")
    ResponseEntity<Resource> archive(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        return jobs.archive(me, id).toResponse();
    }

    /** Corrige l'en-tête (titre, auteurs, instrument, pupitre), avant comme après la publication. */
    @PutMapping(ApiPaths.JOBS + "/{id}/header")
    @ResponseStatus(HttpStatus.ACCEPTED)
    JobDto correctHeader(
            @CurrentMember MemberIdentity me, @PathVariable UUID id, @Valid @RequestBody HeaderRequest request) {
        return jobs.correctHeader(me, id, request);
    }

    /** Regrave la partie avec d'autres réglages de mise en page, avant comme après la publication. */
    @PostMapping(ApiPaths.JOBS + "/{id}/engraving")
    @ResponseStatus(HttpStatus.ACCEPTED)
    JobDto engrave(
            @CurrentMember MemberIdentity me, @PathVariable UUID id, @Valid @RequestBody EngravingRequest request) {
        return jobs.engrave(me, id, request);
    }

    /** Remplace la lecture d'Audiveris par un MusicXML corrigé, avant comme après la publication. */
    @PostMapping(path = ApiPaths.JOBS + "/{id}/musicxml", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.ACCEPTED)
    JobDto correct(@CurrentMember MemberIdentity me, @PathVariable UUID id, @RequestPart("file") MultipartFile file) {
        return jobs.correct(me, id, file);
    }

    /** PDF produit dans le sens demandé (vertical par défaut), à vérifier avant publication. */
    @GetMapping(ApiPaths.JOBS + "/{id}/pdf")
    ResponseEntity<Resource> pdf(
            @CurrentMember MemberIdentity me,
            @PathVariable UUID id,
            @RequestParam(defaultValue = "portrait") Orientation orientation) {
        return jobs.download(me, id, orientation.pdf()).toResponse();
    }

    /** MusicXML reconnu, pour l'aperçu Verovio dans l'interface. */
    @GetMapping(ApiPaths.JOBS + "/{id}/musicxml")
    ResponseEntity<Resource> musicxml(@CurrentMember MemberIdentity me, @PathVariable UUID id) {
        return jobs.download(me, id, FileKind.MUSICXML).toResponse();
    }

    /** Page de l'original (à partir de 1), montrée à côté de la gravure. */
    @GetMapping(ApiPaths.JOBS + "/{id}/original/{page}")
    ResponseEntity<Resource> original(@CurrentMember MemberIdentity me, @PathVariable UUID id, @PathVariable int page) {
        return jobs.original(me, id, page).toResponse();
    }
}
