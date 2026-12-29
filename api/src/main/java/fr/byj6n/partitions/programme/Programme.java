package fr.byj6n.partitions.programme;

import fr.byj6n.partitions.common.AssignedIdEntity;
import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.Role;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Morceaux du catalogue joués à un concert, dans l'ordre. */
@Entity
@Table(name = "programme")
class Programme extends AssignedIdEntity {

    private String name;

    private @Nullable LocalDate eventDate;

    @ElementCollection
    @CollectionTable(name = "programme_piece", joinColumns = @JoinColumn(name = "programme_id"))
    @OrderColumn(name = "position")
    @Column(name = "piece_id")
    private List<@Nullable UUID> pieceIds = new ArrayList<>();

    private Instant createdAt;

    private UUID createdBy;

    protected Programme() {}

    Programme(String name, @Nullable LocalDate eventDate, List<UUID> pieceIds, UUID createdBy, Instant createdAt) {
        super(UUID.randomUUID());
        this.createdBy = createdBy;
        this.createdAt = createdAt;
        describe(name, eventDate, pieceIds);
    }

    final void describe(String name, @Nullable LocalDate eventDate, List<UUID> pieceIds) {
        this.name = name;
        this.eventDate = eventDate;
        this.pieceIds.clear();
        this.pieceIds.addAll(pieceIds);
    }

    /** Son auteur ou un administrateur. */
    boolean isEditableBy(MemberIdentity member) {
        return member.role() == Role.ADMIN || member.id().equals(createdBy);
    }

    String getName() {
        return name;
    }

    @Nullable
    LocalDate getEventDate() {
        return eventDate;
    }

    /** Morceaux dans l'ordre ; ceux qui ont quitté le catalogue laissent un trou, ignoré ici. */
    List<UUID> getPieceIds() {
        return pieceIds.stream().filter(Objects::nonNull).toList();
    }

    UUID getCreatedBy() {
        return createdBy;
    }
}
