package fr.byj6n.partitions.member;

import fr.byj6n.partitions.common.Texts;
import fr.byj6n.partitions.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** Crée le premier administrateur ({@code app.admin-email}) : sans lui, personne ne peut inviter. */
@Component
class AdminBootstrap implements ApplicationRunner {

    static final String DISPLAY_NAME = "Administrateur";
    private static final Logger log = LoggerFactory.getLogger(AdminBootstrap.class);

    private final MemberService members;
    private final AppProperties properties;

    AdminBootstrap(MemberService members, AppProperties properties) {
        this.members = members;
        this.properties = properties;
    }

    @Override
    public void run(ApplicationArguments args) {
        String email = Texts.email(properties.adminEmail());
        if (!email.isEmpty() && !members.exists(email)) {
            members.create(email, DISPLAY_NAME, Role.ADMIN);
            log.info("administrateur {} créé", email);
        }
    }
}
