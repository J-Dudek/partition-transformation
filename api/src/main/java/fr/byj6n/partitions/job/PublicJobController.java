package fr.byj6n.partitions.job;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.storage.FileKind;
import fr.byj6n.partitions.storage.Orientation;
import jakarta.validation.Valid;
import java.net.URI;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Essai sans compte : ouvert à tous, limité par adresse IP (SecurityConfig), purgé après 24 h. */
@RestController
class PublicJobController {

    private static final String FIRST_PART = "1";

    private final JobService jobs;

    PublicJobController(JobService jobs) {
        this.jobs = jobs;
    }

    @PostMapping(path = ApiPaths.PUBLIC_JOBS, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<PublicJobCreated> submit(
            @RequestPart("file") MultipartFile file, @Valid @ModelAttribute SubmitJobForm form) {
        PublicJobCreated created = jobs.submitTrial(file, form);
        return ResponseEntity.created(URI.create(ApiPaths.PUBLIC_JOBS + "/" + created.token()))
                .body(created);
    }

    /** @param part rang de la partie dans le fichier déposé : la première par défaut */
    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}")
    PublicJobDto get(@PathVariable String token, @RequestParam(defaultValue = FIRST_PART) int part) {
        return jobs.trial(token, part);
    }

    /** Regrave une partie de l'essai avec d'autres réglages de mise en page (limité par adresse IP). */
    @PostMapping(ApiPaths.PUBLIC_JOBS + "/{token}/engraving")
    @ResponseStatus(HttpStatus.ACCEPTED)
    PublicJobDto engrave(
            @PathVariable String token,
            @RequestParam(defaultValue = FIRST_PART) int part,
            @Valid @RequestBody EngravingRequest request) {
        return jobs.engraveTrial(token, part, request);
    }

    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}/pdf")
    ResponseEntity<Resource> pdf(
            @PathVariable String token,
            @RequestParam(defaultValue = FIRST_PART) int part,
            @RequestParam(defaultValue = "portrait") Orientation orientation) {
        return jobs.trialDownload(token, part, orientation.pdf()).toResponse();
    }

    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}/musicxml")
    ResponseEntity<Resource> musicxml(@PathVariable String token, @RequestParam(defaultValue = FIRST_PART) int part) {
        return jobs.trialDownload(token, part, FileKind.MUSICXML).toResponse();
    }

    /** Page de l'original (à partir de 1), montrée à côté de la gravure. */
    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}/original/{page}")
    ResponseEntity<Resource> original(
            @PathVariable String token, @RequestParam(defaultValue = FIRST_PART) int part, @PathVariable int page) {
        return jobs.trialOriginal(token, part, page).toResponse();
    }

    /** PDF de toutes les parties du fichier de l'essai, en une archive ZIP. */
    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}/file/archive")
    ResponseEntity<Resource> archive(@PathVariable String token, @RequestParam(defaultValue = FIRST_PART) int part) {
        return jobs.trialArchive(token, part).toResponse();
    }
}
