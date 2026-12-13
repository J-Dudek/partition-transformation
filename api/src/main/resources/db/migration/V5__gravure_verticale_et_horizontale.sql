-- Chaque partie est gravée en A5 vertical et en A5 horizontal ; le musicien choisit au
-- téléchargement. Le worker range donc un PDF par sens de page, et le catalogue retient le
-- nombre de pages de chacun.

-- Rien n'était déployé avant ce changement : seule une base de développement peut contenir
-- des traitements d'avant, gravés en vertical seulement. Ceux qui ne sont pas publiés sont
-- relancés pour être gravés dans les deux sens ; une partie déjà publiée est refusée.
DO
$$
BEGIN
    IF EXISTS (SELECT 1 FROM part) THEN
        RAISE EXCEPTION 'Parties publiées sans version horizontale : réinitialiser cette base de développement (scripts/local.sh reset).';
    END IF;
END
$$;

UPDATE processing_job
   SET status = 'PENDING', attempts = 0, run_after = now(), started_at = NULL,
       finished_at = NULL, pdf_path = NULL, musicxml_path = NULL, result = NULL
 WHERE status = 'SUCCEEDED';

ALTER TABLE processing_job RENAME COLUMN pdf_path TO portrait_pdf_path;
ALTER TABLE processing_job ADD COLUMN landscape_pdf_path text;
ALTER TABLE processing_job DROP CONSTRAINT processing_job_success_has_outputs;
ALTER TABLE processing_job ADD CONSTRAINT processing_job_success_has_outputs
    CHECK (status <> 'SUCCEEDED'
           OR (portrait_pdf_path IS NOT NULL AND landscape_pdf_path IS NOT NULL AND result IS NOT NULL));

ALTER TABLE part RENAME COLUMN page_count TO portrait_page_count;
ALTER TABLE part RENAME CONSTRAINT part_page_count_check TO part_portrait_page_count_check;
ALTER TABLE part ADD COLUMN landscape_page_count smallint NOT NULL
    CONSTRAINT part_landscape_page_count_check CHECK (landscape_page_count >= 1);
