package fr.byj6n.partitions.member;

public enum Role {
    ADMIN,
    MUSICIAN;

    /** Autorité Spring Security correspondante ({@code ROLE_ADMIN}…). */
    public String authority() {
        return "ROLE_" + name();
    }
}
