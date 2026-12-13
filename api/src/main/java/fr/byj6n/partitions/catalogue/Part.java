package fr.byj6n.partitions.catalogue;

import fr.byj6n.partitions.common.AssignedIdEntity;
import fr.byj6n.partitions.job.ProcessingJob;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.jspecify.annotations.Nullable;

/** Partie d'un instrument et d'un pupitre ; ses fichiers sont ceux du traitement dont elle est issue. */
@Entity
@Table(name = "part")
class Part extends AssignedIdEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "piece_id")
    private Piece piece;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "job_id")
    private ProcessingJob job;

    private @Nullable String instrument;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    private @Nullable Integer pupitre;

    private String label;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    private int portraitPageCount;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    private int landscapePageCount;

    private Instant createdAt;

    private UUID createdBy;

    protected Part() {}

    Part(
            Piece piece,
            ProcessingJob job,
            @Nullable String instrument,
            @Nullable Integer pupitre,
            String label,
            int portraitPageCount,
            int landscapePageCount,
            UUID createdBy,
            Instant createdAt) {
        super(UUID.randomUUID());
        this.piece = piece;
        this.job = job;
        this.instrument = instrument;
        this.pupitre = pupitre;
        this.label = label;
        this.portraitPageCount = portraitPageCount;
        this.landscapePageCount = landscapePageCount;
        this.createdBy = createdBy;
        this.createdAt = createdAt;
    }

    Piece getPiece() {
        return piece;
    }

    ProcessingJob getJob() {
        return job;
    }

    @Nullable
    String getInstrument() {
        return instrument;
    }

    @Nullable
    Integer getPupitre() {
        return pupitre;
    }

    String getLabel() {
        return label;
    }

    int getPortraitPageCount() {
        return portraitPageCount;
    }

    int getLandscapePageCount() {
        return landscapePageCount;
    }

    Instant getCreatedAt() {
        return createdAt;
    }
}
