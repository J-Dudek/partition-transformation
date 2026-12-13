package fr.byj6n.partitions.security;

import fr.byj6n.partitions.member.MemberIdentity;
import fr.byj6n.partitions.member.Role;
import java.util.List;
import org.jspecify.annotations.Nullable;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

/** Membre connecté, conservé dans sa session. Pas de mot de passe : connexion par lien magique. */
public record MemberPrincipal(MemberIdentity identity) implements UserDetails {

    @Override
    public List<GrantedAuthority> getAuthorities() {
        return List.of(new SimpleGrantedAuthority(identity.role().authority()));
    }

    @Override
    public @Nullable String getPassword() {
        return null;
    }

    @Override
    public String getUsername() {
        return identity.email();
    }

    public boolean isAdmin() {
        return identity.role() == Role.ADMIN;
    }
}
