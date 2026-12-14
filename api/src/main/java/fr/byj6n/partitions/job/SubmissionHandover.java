package fr.byj6n.partitions.job;

import fr.byj6n.partitions.member.MemberHandover;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Les dépôts d'un membre supprimé, publiés ou non, en cours de traitement compris, passent à l'administrateur
 * qui le supprime : un dépôt sans auteur serait pris pour un essai sans compte, effacé au bout de 24 h.
 */
@Component
class SubmissionHandover implements MemberHandover {

    private final ProcessingJobRepository jobs;

    SubmissionHandover(ProcessingJobRepository jobs) {
        this.jobs = jobs;
    }

    @Override
    public void handOver(UUID member, UUID heir) {
        jobs.reassign(member, heir);
    }
}
