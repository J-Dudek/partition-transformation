package fr.byj6n.partitions.member;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.AppProperties;
import fr.byj6n.partitions.support.ApiTest;
import fr.byj6n.partitions.support.TestProperties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;

class AdminBootstrapTest extends ApiTest {

    @Autowired
    private MemberService members;

    @Test
    void le_premier_administrateur_est_cree_au_demarrage_une_seule_fois() {
        AdminBootstrap bootstrap = bootstrap(" Chef@Fanfare.test ");

        bootstrap.run(new DefaultApplicationArguments());
        bootstrap.run(new DefaultApplicationArguments());

        assertThat(members.list()).singleElement().satisfies(admin -> {
            assertThat(admin.email()).isEqualTo("chef@fanfare.test");
            assertThat(admin.role()).isEqualTo(Role.ADMIN);
            assertThat(admin.displayName()).isEqualTo(AdminBootstrap.DISPLAY_NAME);
        });
    }

    @Test
    void sans_adresse_configuree_personne_n_est_cree() {
        bootstrap(null).run(new DefaultApplicationArguments());

        assertThat(members.list()).isEmpty();
    }

    private AdminBootstrap bootstrap(String adminEmail) {
        AppProperties defaults = TestProperties.defaults();
        return new AdminBootstrap(
                members,
                new AppProperties(
                        defaults.name(),
                        defaults.baseUrl(),
                        defaults.storageRoot(),
                        adminEmail,
                        defaults.timeZone(),
                        defaults.mail(),
                        defaults.magicLink(),
                        defaults.invitation(),
                        defaults.publicJobs()));
    }
}
