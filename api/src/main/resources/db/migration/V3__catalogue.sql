-- Catalogue : morceaux et parties publiées. Les fichiers d'une partie sont ceux du traitement
-- dont elle est issue (processing_job.pdf_path, processing_job.musicxml_path).

CREATE TABLE piece (
    id         uuid        PRIMARY KEY,
    title      text        NOT NULL CHECK (length(trim(title)) > 0),
    composer   text,
    arranger   text,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid        NOT NULL REFERENCES member (id)
);

-- Un morceau est identifié par son titre et son compositeur, sans tenir compte de la casse.
CREATE UNIQUE INDEX piece_identity_idx ON piece (lower(title), lower(coalesce(composer, '')));

CREATE TABLE part (
    id         uuid        PRIMARY KEY,
    piece_id   uuid        NOT NULL REFERENCES piece (id) ON DELETE CASCADE,
    job_id     uuid        NOT NULL UNIQUE REFERENCES processing_job (id),
    instrument text,
    pupitre    smallint    CHECK (pupitre BETWEEN 1 AND 9),
    label      text        NOT NULL,
    page_count smallint    NOT NULL CHECK (page_count >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid        NOT NULL REFERENCES member (id)
);

CREATE INDEX part_piece_idx ON part (piece_id);
