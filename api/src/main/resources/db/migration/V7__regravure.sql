-- Regravure : une partie déjà reconnue est remise en page avec les réglages du musicien
-- (hauteur de portée, espacement entre les lignes, mesures par ligne), sans nouvelle
-- reconnaissance. L'API remet le job en file (PENDING) avec kind = 'ENGRAVE' ; le worker ne
-- refait que la gravure et les PDF, et en cas d'échec rend le job SUCCEEDED avec l'ancienne
-- gravure et le message d'erreur.
ALTER TABLE processing_job
    ADD COLUMN kind text NOT NULL DEFAULT 'PROCESS' CHECK (kind IN ('PROCESS', 'ENGRAVE')),
    -- Réglages par sens de page : {"portrait": {"staff_height_mm": 7.2, "system_spacing": null,
    -- "measures_per_system": 4}, "landscape": {…}} ; null ou absent = automatique.
    ADD COLUMN layout jsonb,
    ADD CONSTRAINT processing_job_engrave_has_source
        CHECK (kind <> 'ENGRAVE' OR (musicxml_path IS NOT NULL AND result IS NOT NULL));
