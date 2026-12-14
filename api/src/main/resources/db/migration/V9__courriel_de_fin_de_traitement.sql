-- Courriel de fin de traitement : le membre qui dépose peut demander à être prévenu. L'API
-- envoie le courriel une fois le traitement terminé (réussi, ou en échec définitif) et note
-- quand ; les parties suivantes d'un fichier découpé (part_number > 1) sont annoncées dans le
-- courriel de la première.
ALTER TABLE processing_job
    ADD COLUMN notify_by_email boolean NOT NULL DEFAULT false,
    ADD COLUMN notified_at timestamptz;

CREATE INDEX processing_job_to_notify ON processing_job (finished_at)
    WHERE notify_by_email AND notified_at IS NULL;
