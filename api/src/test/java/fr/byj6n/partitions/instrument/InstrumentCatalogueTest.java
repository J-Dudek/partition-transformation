package fr.byj6n.partitions.instrument;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/** Le catalogue vient du worker ({@code contracts/instruments.json}). */
class InstrumentCatalogueTest {

    private final InstrumentCatalogue catalogue =
            new InstrumentCatalogue(JsonMapper.builder().build());

    @Test
    void le_catalogue_partage_avec_le_worker_est_charge() {
        assertThat(catalogue.all()).hasSizeGreaterThan(20);
        assertThat(catalogue.find("trompette-sib"))
                .contains(new Instrument("trompette-sib", "Trompette Sib", "Sib", true));
        assertThat(catalogue.find("percussions"))
                .hasValueSatisfying(i -> assertThat(i.transposable()).isFalse());
    }

    @Test
    void un_instrument_inconnu_ou_absent_n_est_pas_trouve() {
        assertThat(catalogue.find("kazoo")).isEmpty();
        assertThat(catalogue.find(null)).isEmpty();
    }

    @Test
    void l_orchestre_va_des_aigus_aux_percussions() {
        assertThat(catalogue.position("piccolo")).isZero();
        assertThat(catalogue.position("clarinette-sib")).isLessThan(catalogue.position("trompette-sib"));
        assertThat(catalogue.position("trompette-sib")).isLessThan(catalogue.position("tuba"));
        assertThat(catalogue.position("percussions")).isEqualTo(catalogue.all().size() - 1);
    }

    @Test
    void les_parties_sans_instrument_connu_vont_a_la_fin() {
        assertThat(catalogue.position(null)).isEqualTo(Integer.MAX_VALUE);
        assertThat(catalogue.position("kazoo")).isEqualTo(Integer.MAX_VALUE);
    }
}
