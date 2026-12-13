package fr.byj6n.partitions.member;

/** Ferme les sessions ouvertes d'un membre (implémenté par la couche sécurité). */
public interface MemberSessions {

    void closeAll(String email);
}
