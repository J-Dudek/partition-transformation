package fr.byj6n.partitions.catalogue;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface PieceRepository extends JpaRepository<Piece, UUID> {

    /** Morceaux qui portent ce titre, sans tenir compte de la casse, du plus ancien au plus récent. */
    @Query("select p from Piece p where lower(p.title) = lower(:title) order by p.createdAt, p.id")
    List<Piece> findByTitle(String title);

    long countByIdIn(Collection<UUID> ids);

    /** Morceaux créés par {@code member}, attribués à {@code heir}. */
    @Modifying
    @Query("update Piece p set p.createdBy = :heir where p.createdBy = :member")
    int reassign(UUID member, UUID heir);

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
