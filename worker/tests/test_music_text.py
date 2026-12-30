# music21 n'est que partiellement typé.
# pyright: reportUnknownMemberType=false
"""Signes musicaux écrits en texte par Verovio, remplacés par leur tracé avant cairosvg."""

import re
from xml.etree import ElementTree

import pytest
from music21 import meter, note, stream, tempo

from pipeline.layout import layout
from pipeline.music_text import (
    Glyph,
    MusicFont,
    TextStyle,
    cairo_text_advance,
    outline_music_text,
    verovio_font,
)

_SVG = "{http://www.w3.org/2000/svg}"
_QUARTER = "\ueca5"  # metNoteQuarterUp
_DOT = "\uecb7"  # metAugmentationDot
_HALF = "\ueca3"  # metNoteHalfUp
_SMUFL = re.compile("[\ue000-\uf8ff]")

FONT = MusicFont(
    units_per_em=1000,
    glyphs={
        _QUARTER: Glyph(advance=300, outline="M0 0L100 0"),
        _DOT: Glyph(advance=100, outline="M5 5L10 10"),
        " ": Glyph(advance=50),
    },
)


def fonts(family: str) -> MusicFont | None:
    return FONT if family == "Leipzig" else None


class Ruler:
    """Avance fictive : une demi-taille par caractère ; retient chaque mesure."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, TextStyle]] = []

    def __call__(self, text: str, style: TextStyle) -> float:
        self.calls.append((text, style))
        return len(text) * style.size / 2


def tempo_svg(*runs: tuple[str, str], anchor: str = "") -> str:
    """Page comme Verovio l'écrit : texte à 0 px, chaque morceau dans son tspan, indenté.

    @param runs (police, texte) : « Leipzig » pour un signe musical, « » pour le texte courant
    """
    spans = "".join(
        f"""
                     <tspan class="text">
                        <tspan {_font(family)}>{text}</tspan>
                     </tspan>"""
        for family, text in runs
    )
    anchor_attribute = f' text-anchor="{anchor}"' if anchor else ""
    return f"""<svg xmlns="http://www.w3.org/2000/svg" id="page">
   <style type="text/css">#page g.tempo {{font-weight:bold;}}#page g.dir {{font-style:italic;}}
   </style>
   <svg class="definition-scale" font-family="Times, serif" viewBox="0 0 14800 21000">
      <g class="page-margin">
         <g id="t1" class="tempo">
            <text x="561" y="857" font-size="0px"{anchor_attribute}>{spans}
            </text>
         </g>
      </g>
   </svg>
</svg>"""


def _font(family: str) -> str:
    """Le signe musical en 560 px dans sa police, le texte courant en 315 px dans celle du texte."""
    return f'font-family="{family}" font-size="560px"' if family else 'font-size="315px"'


def parse(svg: str) -> ElementTree.Element:
    return ElementTree.fromstring(svg)


def glyph_paths(root: ElementTree.Element) -> list[ElementTree.Element]:
    return [path for path in root.iter(f"{_SVG}path") if path.get("class") == "music-text"]


def start_of(root: ElementTree.Element, text: str) -> str | None:
    """Position imposée au morceau de texte `text`, sur son tspan ou sur celui qui l'enveloppe."""
    parents = {child: parent for parent in root.iter() for child in parent}
    span = next(span for span in root.iter(f"{_SVG}tspan") if span.text == text)
    return span.get("x") or parents[span].get("x")


def test_la_figure_de_note_est_remplacee_par_son_trace() -> None:
    svg = tempo_svg(("Leipzig", _QUARTER), ("", " = "), ("", "120"))

    root = parse(outline_music_text(svg, fonts=fonts, advance=Ruler()))

    assert not _SMUFL.search(ElementTree.tostring(root, encoding="unicode"))
    [path] = glyph_paths(root)
    assert path.get("d") == "M0 0L100 0"
    assert path.get("transform") == "translate(561 857) scale(0.56 -0.56)"


def test_le_texte_qui_suit_la_figure_est_pose_apres_elle() -> None:
    svg = tempo_svg(("Leipzig", _QUARTER), ("", " = "), ("", "120"))

    root = parse(outline_music_text(svg, fonts=fonts, advance=Ruler()))

    # 561 + 300 unités × 0,56
    assert start_of(root, " = ") == "729"
    assert start_of(root, "120") is None


def test_le_texte_qui_precede_la_figure_la_decale() -> None:
    svg = tempo_svg(("", "Swing"), ("", " "), ("Leipzig", _QUARTER), ("", " = "), ("", "72"))

    root = parse(outline_music_text(svg, fonts=fonts, advance=Ruler()))

    # « Swing » puis une espace, à 157,5 unités par caractère
    [path] = glyph_paths(root)
    assert path.get("transform") == "translate(1506 857) scale(0.56 -0.56)"
    assert start_of(root, " = ") == "1674"
    assert start_of(root, "Swing") is None


def test_chaque_signe_d_un_meme_texte_avance_d_autant() -> None:
    svg = tempo_svg(("Leipzig", f"{_QUARTER} {_DOT}"), ("", " = "), ("", "60"))

    root = parse(outline_music_text(svg, fonts=fonts, advance=Ruler()))

    note_path, dot = glyph_paths(root)
    assert note_path.get("transform") == "translate(561 857) scale(0.56 -0.56)"
    # la noire, puis le blanc du signe pointé : (300 + 50) × 0,56
    assert dot.get("transform") == "translate(757 857) scale(0.56 -0.56)"
    assert dot.get("d") == "M5 5L10 10"
    assert start_of(root, " = ") == "813"


def test_le_texte_est_mesure_dans_le_style_que_cairosvg_lui_donne() -> None:
    ruler = Ruler()
    svg = tempo_svg(("", "Swing"), ("Leipzig", _QUARTER))

    outline_music_text(svg, fonts=fonts, advance=ruler)

    assert ("Swing", TextStyle("Times", 315.0, bold=True)) in ruler.calls
    # l'indentation, en taille nulle, n'a pas d'avance
    assert all(not text.strip() for text, style in ruler.calls if style.size == 0)


def test_les_blancs_du_texte_transforme_sont_gardes_tels_quels() -> None:
    svg = tempo_svg(("", "Swing"), ("", " "), ("Leipzig", _QUARTER))

    root = parse(outline_music_text(svg, fonts=fonts, advance=Ruler()))

    [text] = root.iter(f"{_SVG}text")
    assert text.get("{http://www.w3.org/XML/1998/namespace}space") == "preserve"


def test_une_page_sans_signe_musical_en_texte_est_rendue_telle_quelle() -> None:
    svg = tempo_svg(("", "Allegro"))

    assert outline_music_text(svg, fonts=fonts, advance=Ruler()) == svg


@pytest.mark.parametrize(
    "svg",
    [
        tempo_svg(("Leipzig", "\ue999"), ("", " = 120")),
        tempo_svg(("Leipzig", _QUARTER), ("", " = 120"), anchor="middle"),
    ],
    ids=["signe-inconnu", "texte-centre"],
)
def test_un_texte_que_l_on_ne_sait_pas_placer_reste_tel_quel(svg: str) -> None:
    assert outline_music_text(svg, fonts=fonts, advance=Ruler()) == svg


def test_la_police_musicale_de_verovio_donne_avance_et_trace() -> None:
    leipzig = verovio_font("Leipzig")

    assert leipzig is not None
    assert leipzig.units_per_em == 1000
    quarter = leipzig.glyphs[_QUARTER]
    assert quarter.advance == 302
    assert quarter.outline is not None
    assert quarter.outline.startswith("M203 126")
    assert leipzig.glyphs[" "].outline is None


@pytest.mark.parametrize("family", ["Times", "serif", "Tinos-Regular", "../Leipzig", ""])
def test_une_police_de_texte_n_est_pas_musicale(family: str) -> None:
    assert verovio_font(family) is None


def test_l_avance_mesuree_par_cairo_s_additionne_et_suit_la_taille() -> None:
    regular = TextStyle("Times", 300.0)
    bold = TextStyle("Times", 300.0, bold=True)

    swing = cairo_text_advance("Swing", regular)

    assert swing > 0
    assert cairo_text_advance("Swing", TextStyle("Times", 600.0)) == pytest.approx(2 * swing)
    assert cairo_text_advance("Sw", regular) + cairo_text_advance("ing", regular) == pytest.approx(
        swing
    )
    assert cairo_text_advance("Swing", bold) >= swing
    assert cairo_text_advance("Swing", TextStyle("Times", 0.0)) == 0


def test_un_tempo_grave_par_verovio_n_a_plus_de_caractere_musical() -> None:
    measure = stream.Measure(number=1)
    measure.insert(0, meter.TimeSignature("4/4"))
    measure.insert(0, tempo.MetronomeMark("Swing", 72, note.Note(type="half")))
    measure.append(note.Note("C5", type="whole"))
    part = stream.Part([measure])
    xml = stream.Score([part]).write("musicxml").read_text(encoding="utf-8")
    [page] = layout(xml).pages
    assert _SMUFL.search(page), "Verovio n'écrit plus la noire en texte : ce module devient inutile"

    root = parse(outline_music_text(page))

    assert not any(_SMUFL.search(text.text or "") for text in root.iter(f"{_SVG}tspan"))
    [path] = glyph_paths(root)
    leipzig = verovio_font("Leipzig")
    assert leipzig is not None
    assert path.get("d") == leipzig.glyphs[_HALF].outline
