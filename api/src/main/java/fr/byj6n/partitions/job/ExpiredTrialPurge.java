package fr.byj6n.partitions.job;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Efface chaque heure les essais sans compte arrivés au bout de leur durée de conservation. */
@Component
class ExpiredTrialPurge {

    private final JobService jobs;

    ExpiredTrialPurge(JobService jobs) {
        this.jobs = jobs;
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT1M")
    void purge() {
        jobs.purgeExpiredTrials();
    }
}
