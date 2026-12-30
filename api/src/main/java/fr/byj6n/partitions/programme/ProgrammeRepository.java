package fr.byj6n.partitions.programme;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface ProgrammeRepository extends JpaRepository<Programme, UUID> {

    /** Du concert le plus lointain au plus ancien, ceux sans date d'abord. */
    @Query("""
            select new fr.byj6n.partitions.programme.ProgrammeSummary(p.id, p.name, p.eventDate, count(piece))
            from Programme p left join p.pieceIds piece
            group by p.id, p.name, p.eventDate, p.createdAt
            order by p.eventDate desc nulls first, p.createdAt desc
            """)
    List<ProgrammeSummary> summaries();

    /** Programmes créés par {@code member}, attribués à {@code heir}. */
    @Modifying
    @Query("update Programme p set p.createdBy = :heir where p.createdBy = :member")
    int reassign(UUID member, UUID heir);

    /** Met {@code replacement} à la place de {@code piece}, sauf dans un programme qui l'a déjà. */
    @Modifying
    @Query(value = """
                    UPDATE programme_piece AS entry
                       SET piece_id = :replacement
                     WHERE entry.piece_id = :piece
                       AND NOT EXISTS (SELECT 1 FROM programme_piece AS other
                                        WHERE other.programme_id = entry.programme_id
                                          AND other.piece_id = :replacement)
                    """, nativeQuery = true)
    int replace(UUID piece, UUID replacement);
}
