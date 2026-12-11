package fr.byj6n.partitions.job;

/** États de {@code processing_job.status}, que le worker fait évoluer. */
public enum JobStatus {
    PENDING,
    RUNNING,
    SUCCEEDED,
    FAILED
}
