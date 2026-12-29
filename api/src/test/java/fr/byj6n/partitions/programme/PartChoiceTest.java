package fr.byj6n.partitions.programme;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.catalogue.PartDto;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

class PartChoiceTest {

    private static final PartDto TROMPETTE_1 = part("trompette-sib", 1);
    private static final PartDto TROMPETTE_3 = part("trompette-sib", 3);
    private static final PartDto COR = part("cor-fa", null);
    private static final PartDto INCONNUE = part(null, 1);
    private static final List<PartDto> PARTS = List.of(TROMPETTE_3, TROMPETTE_1, COR, INCONNUE);

    @Test
    void le_musicien_joue_la_partie_de_sa_voix() {
        assertThat(PartChoice.choose(PARTS, "trompette-sib", 3)).contains(TROMPETTE_3);
    }

    @Test
    void sans_sa_voix_il_joue_la_plus_proche_et_la_plus_haute_a_egalite() {
        assertThat(PartChoice.choose(PARTS, "trompette-sib", 2)).contains(TROMPETTE_1);
        assertThat(PartChoice.choose(PARTS, "trompette-sib", 4)).contains(TROMPETTE_3);
        assertThat(PartChoice.choose(PARTS, "cor-fa", 2)).contains(COR);
    }

    @Test
    void sans_pupitre_il_joue_la_premiere_voix() {
        assertThat(PartChoice.choose(PARTS, "trompette-sib", null)).contains(TROMPETTE_1);
    }

    @Test
    void un_instrument_absent_ou_non_precise_n_a_pas_de_partie() {
        assertThat(PartChoice.choose(PARTS, "tuba", 1)).isEmpty();
        assertThat(PartChoice.choose(PARTS, null, 1)).isEmpty();
    }

    private static PartDto part(@Nullable String instrument, @Nullable Integer pupitre) {
        return new PartDto(
                UUID.randomUUID(),
                UUID.randomUUID(),
                "Partie",
                instrument,
                pupitre,
                new PartDto.PageCounts(1, 1),
                Instant.EPOCH,
                null);
    }
}
