package fr.byj6n.partitions.common;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TextsTest {

    @Test
    void un_texte_vide_devient_absent() {
        assertThat(Texts.clean(null)).isNull();
        assertThat(Texts.clean(" \t\n")).isNull();
        assertThat(Texts.clean("  Marche  ")).isEqualTo("Marche");
    }

    @Test
    void une_adresse_e_mail_est_comparee_sans_casse_ni_espaces() {
        assertThat(Texts.email("  Lea@Fanfare.TEST ")).isEqualTo("lea@fanfare.test");
        assertThat(Texts.email(null)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "Radetzky   | %radetzky%",
                "100%       | %100\\%%",
                "do_ré      | %do\\_ré%",
                "a\\b       | %a\\\\b%",
            })
    void la_saisie_ne_peut_pas_glisser_de_jokers(String query, String pattern) {
        assertThat(Texts.containsPattern(query)).isEqualTo(pattern);
    }

    @Test
    void sans_saisie_tout_correspond() {
        assertThat(Texts.containsPattern(null)).isEqualTo("%");
        assertThat(Texts.containsPattern("  ")).isEqualTo("%");
    }
}
