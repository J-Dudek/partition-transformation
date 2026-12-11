-- Essai public, sans compte : un dépôt sans membre, retrouvé par l'empreinte SHA-256 du jeton
-- secret donné au visiteur (son lien), jamais publié au catalogue, et purgé par l'API 24 h après la
-- fin du traitement avec ses fichiers.

ALTER TABLE processing_job
    ALTER COLUMN submitted_by DROP NOT NULL,
    ADD COLUMN public_token_hash bytea UNIQUE,
    ADD CONSTRAINT processing_job_member_or_public
        CHECK ((submitted_by IS NULL) = (public_token_hash IS NOT NULL));

-- Purge horaire et plafond des essais en attente.
CREATE INDEX processing_job_public_idx ON processing_job (status, finished_at)
    WHERE submitted_by IS NULL;
