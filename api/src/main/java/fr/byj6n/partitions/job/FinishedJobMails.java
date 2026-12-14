package fr.byj6n.partitions.job;

import fr.byj6n.partitions.mail.Mail;
import fr.byj6n.partitions.mail.MailDispatcher;
import fr.byj6n.partitions.mail.MailTemplates;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.MemberService;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Prévient par e-mail le membre qui l'a demandé au dépôt quand son traitement se termine : réussi,
 * avec chaque partie tirée du fichier, ou en échec définitif. Les traitements terminés sont
 * cherchés à intervalle régulier ({@code app.mail.finished-jobs-every}) ; chacun n'est annoncé
 * qu'une fois, même si l'envoi échoue.
 */
@Component
public class FinishedJobMails {

    private static final int BATCH = 20;

    private final ProcessingJobRepository jobs;
    private final MemberService members;
    private final WorkerJson worker;
    private final MailTemplates templates;
    private final MailDispatcher dispatcher;
    private final TransactionTemplate transaction;

    FinishedJobMails(
            ProcessingJobRepository jobs,
            MemberService members,
            WorkerJson worker,
            MailTemplates templates,
            MailDispatcher dispatcher,
            TransactionTemplate transaction) {
        this.jobs = jobs;
        this.members = members;
        this.worker = worker;
        this.templates = templates;
        this.dispatcher = dispatcher;
        this.transaction = transaction;
    }

    @Scheduled(
            fixedDelayString = "${app.mail.finished-jobs-every:PT15S}",
            initialDelayString = "${app.mail.finished-jobs-every:PT15S}")
    void poll() {
        send();
    }

    /**
     * Annonce les traitements terminés depuis le dernier passage.
     *
     * @return nombre d'e-mails envoyés
     */
    public int send() {
        List<Mail> mails = Objects.requireNonNull(transaction.execute(status -> claim()));
        mails.forEach(dispatcher::dispatch);
        return mails.size();
    }

    /** Marque comme annoncés les traitements terminés et rédige leurs e-mails, hors envoi. */
    private List<Mail> claim() {
        List<UUID> ids = jobs.lockFinishedToNotify(BATCH);
        if (ids.isEmpty()) {
            return List.of();
        }
        jobs.markNotified(ids);
        return jobs.findAllById(ids).stream()
                .map(this::mail)
                .flatMap(Optional::stream)
                .toList();
    }

    private Optional<Mail> mail(ProcessingJob job) {
        return Optional.ofNullable(job.getSubmittedBy())
                .flatMap(members::findActive)
                .flatMap(member ->
                        job.getStatus() == JobStatus.SUCCEEDED ? ready(job, member) : Optional.of(failed(job, member)));
    }

    /** Rien si aucun résultat n'est lisible : le traitement reste annoncé, sans e-mail. */
    private Optional<Mail> ready(ProcessingJob job, MemberIdentity member) {
        List<JobResult> parts = jobs.findBySourcePathInOrderByPartNumberAsc(List.of(job.getSourcePath())).stream()
                .map(ProcessingJob::getResult)
                .filter(Objects::nonNull)
                .map(result -> worker.read(result, JobResult.class))
                .toList();
        if (parts.isEmpty()) {
            return Optional.empty();
        }
        List<MailTemplates.ReadyPart> ready = parts.stream()
                .map(result -> new MailTemplates.ReadyPart(result.metadata().partLabel(), result.needsReview()))
                .toList();
        return Optional.of(templates.jobReady(
                member.email(),
                member.displayName(),
                parts.getFirst().metadata().title(),
                ready,
                job.getId()));
    }

    private Mail failed(ProcessingJob job, MemberIdentity member) {
        String filename = Objects.requireNonNullElse(job.getOriginalFilename(), "votre partition");
        return templates.jobFailed(member.email(), member.displayName(), filename, job.getErrorMessage(), job.getId());
    }
}
