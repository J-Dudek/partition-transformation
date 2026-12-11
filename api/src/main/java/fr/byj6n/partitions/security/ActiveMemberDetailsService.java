package fr.byj6n.partitions.security;

import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.member.MemberService;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

/** Seuls les membres actifs peuvent se connecter : un compte désactivé est introuvable ici. */
@Service
class ActiveMemberDetailsService implements UserDetailsService {

    private final MemberService members;

    ActiveMemberDetailsService(MemberService members) {
        this.members = members;
    }

    @Override
    public UserDetails loadUserByUsername(String username) {
        return members.findActive(Texts.email(username))
                .map(MemberPrincipal::new)
                .orElseThrow(() -> new UsernameNotFoundException("membre actif introuvable"));
    }
}
