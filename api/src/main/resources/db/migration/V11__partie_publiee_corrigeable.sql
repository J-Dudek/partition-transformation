-- Une partie publiée se corrige (MusicXML corrigé, éditeur de notes) : le catalogue sert les
-- fichiers de son traitement, regravés sur place par le worker. Le nombre de pages de chaque PDF
-- se lit donc dans le dernier résultat du traitement ; la copie prise à la publication n'aurait
-- plus suivi.
ALTER TABLE part
    DROP COLUMN portrait_page_count,
    DROP COLUMN landscape_page_count;
