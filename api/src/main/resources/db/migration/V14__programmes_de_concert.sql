-- Programmes de concert : des morceaux du catalogue dans l'ordre où ils sont joués. Chaque musicien en
-- tire un seul PDF, avec sa partie de chaque morceau.
CREATE TABLE programme (
    id         uuid        PRIMARY KEY,
    name       text        NOT NULL CHECK (length(trim(name)) > 0),
    event_date date,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid        NOT NULL REFERENCES member (id)
);

-- Un morceau retiré du catalogue quitte les programmes ; les positions gardent alors un trou.
CREATE TABLE programme_piece (
    programme_id uuid    NOT NULL REFERENCES programme (id) ON DELETE CASCADE,
    position     integer NOT NULL CHECK (position >= 0),
    piece_id     uuid    NOT NULL REFERENCES piece (id) ON DELETE CASCADE,
    PRIMARY KEY (programme_id, position)
);

CREATE INDEX programme_piece_piece_idx ON programme_piece (piece_id);
