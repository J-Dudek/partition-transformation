package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.common.AssignedIdEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Morceau du répertoire, reconnu par son titre et son compositeur (voir {@link PieceIdentity}). */
@Entity
@Table(name = "piece")
class Piece extends AssignedIdEntity {

    private String title;

    private @Nullable String composer;

    private @Nullable String arranger;

    private Instant createdAt;

    private UUID createdBy;

    protected Piece() {}

    Piece(String title, @Nullable String composer, @Nullable String arranger, UUID createdBy, Instant createdAt) {
        super(UUID.randomUUID());
        this.title = title;
        this.composer = composer;
        this.arranger = arranger;
        this.createdBy = createdBy;
        this.createdAt = createdAt;
    }

    /** Titre et auteurs corrigés par un musicien. */
    void describe(String title, @Nullable String composer, @Nullable String arranger) {
        this.title = title;
        this.composer = composer;
        this.arranger = arranger;
    }

    String getTitle() {
        return title;
    }

    @Nullable
    String getComposer() {
        return composer;
    }

    @Nullable
    String getArranger() {
        return arranger;
    }
}
