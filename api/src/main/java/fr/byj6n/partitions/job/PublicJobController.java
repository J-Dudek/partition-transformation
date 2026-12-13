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

    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}")
    PublicJobDto get(@PathVariable String token) {
        return jobs.trial(token);
    }

    /** Regrave l'essai avec d'autres réglages de mise en page (limité par adresse IP). */
    @PostMapping(ApiPaths.PUBLIC_JOBS + "/{token}/engraving")
    @ResponseStatus(HttpStatus.ACCEPTED)
    PublicJobDto engrave(@PathVariable String token, @Valid @RequestBody EngravingRequest request) {
        return jobs.engraveTrial(token, request);
    }

    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}/pdf")
    ResponseEntity<Resource> pdf(
            @PathVariable String token, @RequestParam(defaultValue = "portrait") Orientation orientation) {
        return jobs.trialDownload(token, orientation.pdf()).toResponse();
    }

    @GetMapping(ApiPaths.PUBLIC_JOBS + "/{token}/musicxml")
    ResponseEntity<Resource> musicxml(@PathVariable String token) {
        return jobs.trialDownload(token, FileKind.MUSICXML).toResponse();
    }
}
