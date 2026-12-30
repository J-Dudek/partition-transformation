package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.job.JobResult;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

/**
 * Rattache chaque partie au morceau que désigne son en-tête ({@link PieceIdentity}) : un morceau naît
 * avec sa première partie et disparaît avec la dernière.
 */
@Component
class PieceRegistry {

    private final PieceRepository pieces;
    private final PartRepository parts;
    private final List<PieceReplacement> replacements;
    private final Clock clock;

    PieceRegistry(PieceRepository pieces, PartRepository parts, List<PieceReplacement> replacements, Clock clock) {
        this.pieces = pieces;
        this.parts = parts;
        this.replacements = replacements;
        this.clock = clock;
    }

    /** Morceau de cet en-tête, créé au nom de {@code author} s'il n'existe pas. */
    Piece join(JobResult.Metadata header, UUID author) {
        return find(header).orElseGet(() -> create(header, author));
    }

    /**
     * Partie publiée dont l'en-tête vient d'être corrigé : elle rejoint le morceau qu'il désigne. Si
     * elle reste dans le sien, il prend le titre et les auteurs saisis ; un auteur laissé vide n'efface
     * celui du morceau que si cette partie est la seule.
     */
    void follow(Part part, JobResult.Metadata header, UUID author) {
        part.describe(header.instrument(), header.pupitre(), header.partLabel());
        Piece current = part.getPiece();
        boolean alone = parts.countByPieceId(current.getId()) == 1;
        Optional<Piece> known = find(header);
        boolean stays =
                known.map(piece -> piece.getId().equals(current.getId())).orElse(alone);
        if (stays) {
            current.describe(
                    header.title(),
                    alone ? header.composer() : either(header.composer(), current.getComposer()),
                    alone ? header.arranger() : either(header.arranger(), current.getArranger()));
            return;
        }
        Piece joined = known.orElseGet(() -> create(header, author));
        part.moveTo(joined);
        parts.flush();
        if (alone) {
            replacements.forEach(replacement -> replacement.replace(current.getId(), joined.getId()));
        }
        removeIfEmpty(current);
    }

    void removeIfEmpty(Piece piece) {
        if (parts.countByPieceId(piece.getId()) == 0) {
            pieces.delete(piece);
        }
    }

    private static @Nullable String either(@Nullable String given, @Nullable String known) {
        return given == null ? known : given;
    }

    private Optional<Piece> find(JobResult.Metadata header) {
        return PieceIdentity.find(pieces.findByTitle(header.title()), Piece::getComposer, header.composer());
    }

    private Piece create(JobResult.Metadata header, UUID author) {
        return pieces.save(new Piece(header.title(), header.composer(), header.arranger(), author, clock.instant()));
    }
}
