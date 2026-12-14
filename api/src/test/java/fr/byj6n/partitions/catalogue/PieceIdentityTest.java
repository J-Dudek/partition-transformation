package fr.byj6n.partitions.catalogue;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

class PieceIdentityTest {

    /** Morceau de même titre, réduit à son compositeur. */
    private record Candidate(String name, @Nullable String composer) {}

    private static Optional<String> find(@Nullable String composer, Candidate... sameTitle) {
        Function<Candidate, @Nullable String> composerOf = Candidate::composer;
        return PieceIdentity.find(Arrays.asList(sameTitle), composerOf, composer)
                .map(Candidate::name);
    }

    @Test
    void un_compositeur_mal_lu_d_une_lettre_ou_deux_designe_le_meme_morceau() {
        Candidate first = new Candidate("premier", "Stefani Germanotta and Nadir");

        assertThat(find("Stefam Germanotta and Nadlr", first)).contains("premier");
        assertThat(find("W. A. Mozarl", new Candidate("marche", "W. A. Mozart")))
                .contains("marche");
    }

    @Test
    void la_casse_les_accents_et_la_ponctuation_ne_comptent_pas() {
        assertThat(find("ANTONIN DVORAK", new Candidate("symphonie", "Antonín Dvořák")))
                .contains("symphonie");
        assertThat(find("J.-S. Bach", new Candidate("choral", "J S Bach"))).contains("choral");
    }

    @Test
    void deux_compositeurs_differents_font_deux_morceaux() {
        assertThat(find("Charles Gounod", new Candidate("schubert", "Franz Schubert")))
                .isEmpty();
        assertThat(find("Bech", new Candidate("bach", "Bach"))).isEmpty();
    }

    @Test
    void le_morceau_le_plus_proche_l_emporte_puis_le_plus_ancien() {
        Candidate anonymous = new Candidate("anonyme", "Anonyme");
        Candidate traditional = new Candidate("traditionnel", "Traditionnel");
        Candidate again = new Candidate("doublon", "Traditionnel");

        assertThat(find("Traditionnei", anonymous, traditional, again)).contains("traditionnel");
        assertThat(find("Anonyme", anonymous, traditional)).contains("anonyme");
    }

    @Test
    void un_compositeur_non_lu_rejoint_le_seul_morceau_de_ce_titre() {
        assertThat(find(null, new Candidate("marche", "Anonyme"))).contains("marche");
        assertThat(find("Anonyme", new Candidate("marche", null))).contains("marche");
        assertThat(find(" ", new Candidate("marche", null))).contains("marche");
    }

    @Test
    void un_compositeur_non_lu_ne_choisit_pas_entre_plusieurs_morceaux() {
        Candidate schubert = new Candidate("schubert", "Franz Schubert");
        Candidate gounod = new Candidate("gounod", "Charles Gounod");

        assertThat(find(null, schubert, gounod)).isEmpty();
        assertThat(find(null, schubert, gounod, new Candidate("sans", null))).contains("sans");
    }

    @Test
    void sans_morceau_de_ce_titre_il_faut_le_creer() {
        assertThat(PieceIdentity.find(List.<Candidate>of(), Candidate::composer, "Anonyme"))
                .isEmpty();
    }

    @Test
    void la_distance_compte_les_lettres_ajoutees_retirees_ou_remplacees() {
        assertThat(PieceIdentity.distance("nadir", "nadlr")).isEqualTo(1);
        assertThat(PieceIdentity.distance("stefani", "stefam")).isEqualTo(2);
        assertThat(PieceIdentity.distance("", "bach")).isEqualTo(4);
        assertThat(PieceIdentity.distance("bach", "bach")).isZero();
    }
}
