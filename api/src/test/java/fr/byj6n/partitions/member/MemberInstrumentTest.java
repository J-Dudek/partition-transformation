package fr.byj6n.partitions.member;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.config.ApiPaths;
import fr.byj6n.partitions.support.ApiTest;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Instrument et pupitre que chaque membre indique pour lui-même. */
class MemberInstrumentTest extends ApiTest {

    private Cookie lea;

    @BeforeEach
    void signIn() {
        lea = sessionFor(fixtures.musician("lea@fanfare.test"));
    }

    @Test
    void un_nouveau_membre_n_a_pas_d_instrument() {
        assertThat(me()).bodyJson().extractingPath("$.instrument").isNull();
        assertThat(me()).bodyJson().extractingPath("$.pupitre").isNull();
    }

    @Test
    void le_membre_choisit_son_instrument_et_sa_voix() {
        assertThat(choose("{\"instrument\": \"clarinette-sib\", \"pupitre\": 2}"))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.instrument")
                .isEqualTo("clarinette-sib");

        assertThat(me()).bodyJson().extractingPath("$.pupitre").isEqualTo(2);
    }

    @Test
    void sans_instrument_la_voix_est_oubliee() {
        choose("{\"instrument\": \"clarinette-sib\", \"pupitre\": 2}");

        assertThat(choose("{\"instrument\": \"\", \"pupitre\": 2}")).hasStatusOk();

        assertThat(me()).bodyJson().extractingPath("$.instrument").isNull();
        assertThat(me()).bodyJson().extractingPath("$.pupitre").isNull();
    }

    @Test
    void un_choix_invalide_est_refuse() {
        assertThat(choose("{\"instrument\": \"kazoo\"}")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(choose("{\"instrument\": \"clarinette-sib\", \"pupitre\": 10}"))
                .hasStatus(HttpStatus.BAD_REQUEST);
    }

    private MvcTestResult me() {
        return mvc.get().uri(ApiPaths.ME).cookie(lea).exchange();
    }

    private MvcTestResult choose(String choice) {
        return mvc.put()
                .uri(ApiPaths.ME + "/instrument")
                .contentType(MediaType.APPLICATION_JSON)
                .content(choice)
                .cookie(lea)
                .with(xsrf())
                .exchange();
    }
}
