package fr.byj6n.partitions.member;

import fr.byj6n.partitions.common.AssignedIdEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.jspecify.annotations.Nullable;

@Entity
@Table(name = "member")
public class Member extends AssignedIdEntity {

    private String email;

    private String displayName;

    @Enumerated(EnumType.STRING)
    private Role role;

    private boolean active;

    private Instant createdAt;

    private @Nullable Instant lastLoginAt;

    /** Clé de l'instrument que joue le membre, dans le catalogue. */
    private @Nullable String instrument;

    @JdbcTypeCode(SqlTypes.SMALLINT)
    private @Nullable Integer pupitre;

    protected Member() {}

    public Member(String email, String displayName, Role role, Instant createdAt) {
        super(UUID.randomUUID());
        this.email = email;
        this.displayName = displayName;
        this.role = role;
        this.active = true;
        this.createdAt = createdAt;
    }

    public String getEmail() {
        return email;
    }

    public String getDisplayName() {
        return displayName;
    }

    public Role getRole() {
        return role;
    }

    public boolean isActive() {
        return active;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public @Nullable Instant getLastLoginAt() {
        return lastLoginAt;
    }

    public @Nullable String getInstrument() {
        return instrument;
    }

    public @Nullable Integer getPupitre() {
        return pupitre;
    }

    /** Un pupitre n'a de sens qu'avec un instrument. */
    void chooseInstrument(@Nullable String instrument, @Nullable Integer pupitre) {
        this.instrument = instrument;
        this.pupitre = instrument == null ? null : pupitre;
    }

    void recordLogin(Instant at) {
        this.lastLoginAt = at;
    }

    void changeRole(Role role) {
        this.role = role;
    }

    void changeActive(boolean active) {
        this.active = active;
    }
}
