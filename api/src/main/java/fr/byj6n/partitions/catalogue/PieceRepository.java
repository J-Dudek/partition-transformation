package fr.byj6n.partitions.catalogue;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface PieceRepository extends JpaRepository<Piece, UUID> {

    /** Même règle que l'index unique {@code piece_identity_idx}. */
    @Query("""
            select p from Piece p
            where lower(p.title) = lower(:title)
              and lower(coalesce(p.composer, '')) = lower(coalesce(:composer, ''))
            """)
    Optional<Piece> findByIdentity(String title, @Nullable String composer);

    /** @param pattern motif {@code LIKE} en minuscules (voir {@code Texts.containsPattern}) */
    @Query("""
            select new fr.byj6n.partitions.catalogue.PieceSummary(
                p.id, p.title, p.composer, p.arranger, count(part.id))
            from Piece p left join Part part on part.piece = p
            where lower(p.title) like :pattern escape '\\'
               or lower(coalesce(p.composer, '')) like :pattern escape '\\'
            group by p.id, p.title, p.composer, p.arranger
            order by lower(p.title)
            """)
    List<PieceSummary> search(String pattern);
}
