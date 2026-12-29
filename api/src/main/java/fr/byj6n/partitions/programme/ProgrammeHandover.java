package fr.byj6n.partitions.programme;

import fr.byj6n.partitions.catalogue.PieceReplacement;
import fr.byj6n.partitions.member.MemberHandover;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Les programmes survivent à leur auteur, au nom de l'administrateur qui supprime son compte, et
 * suivent un morceau que la correction de sa dernière partie fait rejoindre un autre.
 */
@Component
class ProgrammeHandover implements MemberHandover, PieceReplacement {

    private final ProgrammeRepository programmes;

    ProgrammeHandover(ProgrammeRepository programmes) {
        this.programmes = programmes;
    }

    @Override
    public void handOver(UUID member, UUID heir) {
        programmes.reassign(member, heir);
    }

    @Override
    public void replace(UUID piece, UUID replacement) {
        programmes.replace(piece, replacement);
    }
}
