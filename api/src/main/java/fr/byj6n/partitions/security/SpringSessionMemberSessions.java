package fr.byj6n.partitions.security;

import fr.byj6n.partitions.member.MemberSessions;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Component;

/** Sessions stockées par Spring Session JDBC, indexées par adresse e-mail du membre. */
@Component
class SpringSessionMemberSessions implements MemberSessions {

    private final FindByIndexNameSessionRepository<? extends Session> sessions;

    SpringSessionMemberSessions(FindByIndexNameSessionRepository<? extends Session> sessions) {
        this.sessions = sessions;
    }

    @Override
    public void closeAll(String email) {
        sessions.findByPrincipalName(email).keySet().forEach(sessions::deleteById);
    }
}
