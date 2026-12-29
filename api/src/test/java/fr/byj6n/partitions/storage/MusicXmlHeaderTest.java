package fr.byj6n.partitions.storage;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;

class MusicXmlHeaderTest {

    private static final PartHeader HEADER = new PartHeader("Été & Hiver", "W. A. Mozart", "J. Dupont", "Cor Fa 1");

    /** Tel que le worker l'exporte après une lecture d'Audiveris. */
    private static final String READ = """
            <?xml version="1.0" encoding="utf-8"?>
            <!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" \
            "http://www.musicxml.org/dtds/partwise.dtd">
            <score-partwise version="4.0">
              <movement-title>Eté 8 Hlver</movement-title>
              <identification>
                <creator type="composer">W. A. Mozarl</creator>
                <creator type="lyricist">Anonyme</creator>
                <encoding><software>music21</software></encoding>
              </identification>
              <defaults><scaling/></defaults>
              <credit page="1"><credit-words>Eté 8 Hlver</credit-words></credit>
              <part-list>
                <score-part id="P1">
                  <part-name>Voice</part-name>
                  <part-abbreviation>V.</part-abbreviation>
                  <score-instrument id="I1"><instrument-name>Voice</instrument-name></score-instrument>
                </score-part>
              </part-list>
              <part id="P1"><measure number="1"/></part>
            </score-partwise>
            """;

    @Test
    void l_en_tete_remplace_ce_qui_a_ete_lu() {
        assertThat(written(READ))
                .contains("<work><work-title>Été &amp; Hiver</work-title></work>")
                .contains("<creator type=\"composer\">W. A. Mozart</creator>")
                .contains("<creator type=\"arranger\">J. Dupont</creator>")
                .contains("<part-name>Cor Fa 1</part-name>")
                .contains("<instrument-name>Cor Fa 1</instrument-name>")
                .doesNotContain("Hlver", "Mozarl", "Voice", "movement-title", "part-abbreviation", "<credit");
    }

    @Test
    void le_reste_du_document_est_garde() {
        assertThat(written(READ))
                .contains("<creator type=\"lyricist\">Anonyme</creator>")
                .contains("<software>music21</software>")
                .contains("-//Recordare//DTD MusicXML 4.0 Partwise//EN")
                .contains("<part id=\"P1\"><measure number=\"1\"/></part>");
    }

    @Test
    void les_elements_ajoutes_respectent_l_ordre_du_format() {
        assertThat(written("""
                        <score-partwise><defaults/><part-list><score-part id="P1"/></part-list></score-partwise>
                        """))
                .containsSubsequence(
                        "<work>", "<identification>", "\"composer\"", "\"arranger\"", "<defaults/>", "<part-name>");
    }

    @Test
    void un_auteur_inconnu_n_est_pas_ecrit() {
        PartHeader anonymous = new PartHeader("Marche", null, null, "Cor Fa 1");

        assertThat(text(MusicXmlHeader.write(resource(READ), anonymous)))
                .doesNotContain("\"composer\"", "\"arranger\"")
                .contains("\"lyricist\"");
    }

    @Test
    void les_parties_d_un_conducteur_gardent_leur_nom() {
        assertThat(written("""
                        <score-partwise><part-list>
                          <score-part id="P1"><part-name>Flûte</part-name></score-part>
                          <score-part id="P2"><part-name>Tuba</part-name></score-part>
                        </part-list></score-partwise>
                        """)).contains("Flûte", "Tuba").doesNotContain("Cor Fa 1");
    }

    @Test
    void un_document_illisible_est_servi_tel_quel() {
        Resource broken = resource("<score-partwise>");

        assertThat(MusicXmlHeader.write(broken, HEADER)).isSameAs(broken);
    }

    @Test
    void une_entite_externe_n_est_pas_lue() {
        assertThat(written("""
                        <!DOCTYPE score-partwise [<!ENTITY secret SYSTEM "file:///etc/hostname">]>
                        <score-partwise><part-list><score-part id="P1"><part-name>&secret;</part-name></score-part>
                        </part-list><part id="P1">[&secret;]</part></score-partwise>
                        """)).contains("<part id=\"P1\">[").doesNotContainPattern("\\[\\w+");
    }

    private static String written(String musicxml) {
        return text(MusicXmlHeader.write(resource(musicxml), HEADER));
    }

    private static Resource resource(String musicxml) {
        return new ByteArrayResource(musicxml.getBytes(StandardCharsets.UTF_8));
    }

    private static String text(Resource resource) {
        try {
            return resource.getContentAsString(StandardCharsets.UTF_8);
        } catch (IOException exception) {
            throw new AssertionError(exception);
        }
    }
}
