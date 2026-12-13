-- Membres de la fanfare, invitations et jetons du lien magique.
-- Les jetons ne sont jamais stockés en clair : seule leur empreinte SHA-256 est conservée.

CREATE TABLE member (
    id            uuid        PRIMARY KEY,
    email         text        NOT NULL UNIQUE CHECK (email = lower(email)),
    display_name  text        NOT NULL CHECK (length(trim(display_name)) > 0),
    role          text        NOT NULL CHECK (role IN ('ADMIN', 'MUSICIAN')),
    active        boolean     NOT NULL DEFAULT true,
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

CREATE TABLE invitation (
    id          uuid        PRIMARY KEY,
    email       text        NOT NULL CHECK (email = lower(email)),
    role        text        NOT NULL CHECK (role IN ('ADMIN', 'MUSICIAN')),
    token_hash  bytea       NOT NULL UNIQUE,
    invited_by  uuid        NOT NULL REFERENCES member (id),
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    accepted_at timestamptz
);

-- Une seule invitation en attente par adresse : une nouvelle invitation remplace l'ancienne.
CREATE UNIQUE INDEX invitation_pending_email_idx ON invitation (email) WHERE accepted_at IS NULL;

CREATE TABLE one_time_token (
    token_hash bytea       PRIMARY KEY,
    username   text        NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX one_time_token_expires_idx ON one_time_token (expires_at);

-- Chaque dépôt a un auteur, et chacun retrouve ses dépôts récents.
ALTER TABLE processing_job
    ALTER COLUMN submitted_by SET NOT NULL,
    ADD CONSTRAINT processing_job_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES member (id);

CREATE INDEX processing_job_submitted_by_idx ON processing_job (submitted_by, created_at DESC);
