-- File des traitements de partitions.
-- L'API insère un job (statut PENDING) après avoir déposé le fichier sur le volume partagé ;
-- le worker le réclame (FOR UPDATE SKIP LOCKED), le traite et y range ses résultats.

CREATE TABLE processing_job (
    id                uuid        PRIMARY KEY,
    status            text        NOT NULL DEFAULT 'PENDING'
                                  CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED')),

    -- Demande : fichier déposé (chemin relatif à la racine du volume) et saisie du musicien
    source_path       text        NOT NULL,
    original_filename text,
    title             text,
    composer          text,
    arranger          text,
    instrument        text,
    pupitre           smallint    CHECK (pupitre BETWEEN 1 AND 9),
    target_instrument text,
    octave_shift      smallint    NOT NULL DEFAULT 0 CHECK (octave_shift BETWEEN -2 AND 2),
    submitted_by      uuid,

    -- Exécution
    attempts          smallint    NOT NULL DEFAULT 0,
    max_attempts      smallint    NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
    run_after         timestamptz NOT NULL DEFAULT now(),
    locked_by         text,
    locked_until      timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    started_at        timestamptz,
    finished_at       timestamptz,

    -- Résultat
    pdf_path          text,
    musicxml_path     text,
    result            jsonb,
    error_message     text,
    error_details     text,

    CONSTRAINT processing_job_running_is_locked
        CHECK (status <> 'RUNNING' OR (locked_by IS NOT NULL AND locked_until IS NOT NULL)),
    CONSTRAINT processing_job_success_has_outputs
        CHECK (status <> 'SUCCEEDED' OR (pdf_path IS NOT NULL AND result IS NOT NULL))
);

-- Premier déposé, premier servi parmi les jobs disponibles (run_after <= now()).
CREATE INDEX processing_job_pending_idx ON processing_job (created_at)
    WHERE status = 'PENDING';
CREATE INDEX processing_job_running_idx ON processing_job (locked_until)
    WHERE status = 'RUNNING';

-- Réveille les workers en attente (LISTEN processing_job) dès qu'un job devient disponible.
CREATE FUNCTION notify_processing_job() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM pg_notify('processing_job', NEW.id::text);
    RETURN NEW;
END;
$$;

CREATE TRIGGER processing_job_available
    AFTER INSERT OR UPDATE OF status ON processing_job
    FOR EACH ROW
    WHEN (NEW.status = 'PENDING')
    EXECUTE FUNCTION notify_processing_job();

-- Prévient l'API (LISTEN processing_job_done) quand un traitement se termine.
CREATE FUNCTION notify_processing_job_done() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM pg_notify('processing_job_done', NEW.id::text);
    RETURN NEW;
END;
$$;

CREATE TRIGGER processing_job_finished
    AFTER UPDATE OF status ON processing_job
    FOR EACH ROW
    WHEN (NEW.status IN ('SUCCEEDED', 'FAILED') AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION notify_processing_job_done();
