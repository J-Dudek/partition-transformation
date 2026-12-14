-- Découpage d'un fichier en parties : un PDF qui enchaîne plusieurs parties (une par instrument ou
-- pupitre) en donne autant. La première reste dans le traitement déposé ; le worker range chacune
-- des suivantes dans un nouveau traitement réussi du même fichier (même source_path, même saisie),
-- numéroté dans l'ordre du fichier. Le fichier déposé n'est effacé qu'avec la dernière d'entre elles.

ALTER TABLE processing_job
    ADD COLUMN part_number smallint NOT NULL DEFAULT 1 CHECK (part_number >= 1),
    ADD CONSTRAINT processing_job_file_part UNIQUE (source_path, part_number);

-- Les parties suivantes d'un essai sans compte n'ont pas de jeton à elles : le visiteur les ouvre
-- avec celui de la première partie, par le fichier qu'elles partagent.
ALTER TABLE processing_job
    DROP CONSTRAINT processing_job_member_or_public,
    ADD CONSTRAINT processing_job_member_or_public
        CHECK ((submitted_by IS NULL) = (public_token_hash IS NOT NULL)
               OR (part_number > 1 AND submitted_by IS NULL AND public_token_hash IS NULL));
