package fr.byj6n.partitions.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HexFormat;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class SecretTokenTest {

    @Test
    void un_jeton_porte_256_bits_aleatoires_lisibles_dans_une_url() {
        String value = SecretToken.generate().value();

        assertThat(value).hasSize(43).matches("[A-Za-z0-9_-]+");
    }

    @Test
    void deux_jetons_ne_se_ressemblent_pas() {
        assertThat(IntStream.range(0, 1000).mapToObj(i -> SecretToken.generate().value()))
                .doesNotHaveDuplicates();
    }

    @Test
    void l_empreinte_est_le_sha_256_du_jeton() {
        assertThat(HexFormat.of().formatHex(SecretToken.hash("abc")))
                .isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    @Test
    void l_empreinte_d_un_jeton_genere_correspond_a_sa_valeur() {
        SecretToken token = SecretToken.generate();

        assertThat(token.hash()).isEqualTo(SecretToken.hash(token.value()));
    }

    @Test
    void l_empreinte_renvoyee_est_une_copie() {
        SecretToken token = SecretToken.generate();
        byte[] copy = token.hash();
        copy[0]++;

        assertThat(token.hash()).isNotEqualTo(copy);
    }
}
