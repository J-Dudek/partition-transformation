package fr.byj6n.partitions.member;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.security.core.annotation.AuthenticationPrincipal;

/**
 * Injecte l'identité ({@link MemberIdentity}) du membre connecté dans un contrôleur. Le principal
 * de la session ({@code MemberPrincipal}) expose cette identité par {@code identity()}.
 */
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@AuthenticationPrincipal(expression = "identity()")
public @interface CurrentMember {}
