-- Instrument et pupitre que joue chaque membre, qu'il choisit lui-même : ses parties lui sont
-- montrées d'abord, et composent son programme de concert. L'instrument est une clé du catalogue
-- partagé avec le worker (contracts/instruments.json).
ALTER TABLE member
    ADD COLUMN instrument text,
    ADD COLUMN pupitre smallint CHECK (pupitre BETWEEN 1 AND 9),
    ADD CONSTRAINT member_pupitre_has_instrument CHECK (pupitre IS NULL OR instrument IS NOT NULL);
