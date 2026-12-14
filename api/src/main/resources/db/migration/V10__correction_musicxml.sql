-- Correction : le musicien remplace la lecture d'Audiveris par un MusicXML corrigé (dans
-- MuseScore, d'après le MusicXML téléchargé). L'API range le fichier à results/<id>/correction
-- (convention du worker : ResultPaths.correction) et remet le job en file avec
-- kind = 'CORRECT' ; le worker le contrôle puis le grave avec l'en-tête et les réglages de la
-- partie, sans nouvelle reconnaissance. En cas d'échec, comme pour une regravure, le job
-- redevient SUCCEEDED avec la partie précédente et le message d'erreur.
ALTER TABLE processing_job
    DROP CONSTRAINT processing_job_kind_check,
    ADD CONSTRAINT processing_job_kind_check CHECK (kind IN ('PROCESS', 'ENGRAVE', 'CORRECT')),
    DROP CONSTRAINT processing_job_engrave_has_source,
    ADD CONSTRAINT processing_job_engrave_has_source
        CHECK (kind = 'PROCESS' OR (musicxml_path IS NOT NULL AND result IS NOT NULL));
