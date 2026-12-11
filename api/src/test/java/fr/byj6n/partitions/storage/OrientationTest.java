package fr.byj6n.partitions.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import org.junit.jupiter.api.Test;

class OrientationTest {

    @Test
    void l_orientation_s_ecrit_en_minuscules_comme_cote_worker() {
        assertThat(Orientation.PORTRAIT.value()).isEqualTo("portrait");
        assertThat(Orientation.fromValue("landscape")).isEqualTo(Orientation.LANDSCAPE);
    }

    @Test
    void chaque_orientation_designe_son_pdf() {
        assertThat(Orientation.PORTRAIT.pdf()).isEqualTo(FileKind.PORTRAIT_PDF);
        assertThat(Orientation.LANDSCAPE.pdf()).isEqualTo(FileKind.LANDSCAPE_PDF);
    }

    @Test
    void une_orientation_inconnue_est_refusee() {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> Orientation.fromValue("LANDSCAPE"))
                .withMessageContaining("LANDSCAPE");
    }
}
