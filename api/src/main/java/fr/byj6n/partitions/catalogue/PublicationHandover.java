package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.member.MemberHandover;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Les morceaux et les parties publiés par un membre supprimé restent au catalogue, au nom de l'administrateur. */
@Component
class PublicationHandover implements MemberHandover {

    private final PieceRepository pieces;
    private final PartRepository parts;

    PublicationHandover(PieceRepository pieces, PartRepository parts) {
        this.pieces = pieces;
        this.parts = parts;
    }

    @Override
    public void handOver(UUID member, UUID heir) {
        pieces.reassign(member, heir);
        parts.reassign(member, heir);
    }
}
