import dataclasses
import re
from itertools import pairwise
from xml.etree import ElementTree

import pytest

from pipeline.config import Orientation, PipelineConfig
from pipeline.errors import LayoutError
from pipeline.layout import (
    STAFF_MM_PER_UNIT,
    LayoutSettings,
    PageGeometry,
    VerovioEngraver,
    VerovioOptions,
    engraving_source,
    layout,
    staff_lines_mm,
    verovio_options,
)
from tests.builders import build_score_xml


class FakeEngraver:
    """Graveur simulé : la musique passe sur une page de plus au-delà de `threshold`."""

    def __init__(self, threshold: float, pages: tuple[str, ...] = ("<svg/>",)) -> None:
        self.threshold = threshold
        self.pages = pages
        self.loaded: tuple[str, VerovioOptions] | None = None
        self.counted: list[float] = []

    def load(self, musicxml: str, options: VerovioOptions) -> None:
        self.loaded = (musicxml, options)

    @property
    def options(self) -> VerovioOptions:
        assert self.loaded is not None
        return self.loaded[1]

    @property
    def source(self) -> str:
        assert self.loaded is not None
        return self.loaded[0]

    def page_count(self, unit: float) -> int:
        self.counted.append(unit)
        return 1 if unit < self.threshold else 2

    def render(self, unit: float) -> tuple[str, ...]:
        return self.pages


def _svg_ratio(svg: str) -> float:
    match = re.search(r'<svg width="([\d.]+)px" height="([\d.]+)px"', svg)
    assert match is not None
    return float(match.group(1)) / float(match.group(2))


def test_une_partie_courte_tient_sur_une_page_a_la_taille_maximale(
    short_part_xml: str, config: PipelineConfig
) -> None:
    result = layout(short_part_xml, config=config)
    assert result.page_count == 1
    assert result.staff_height_mm == pytest.approx(config.max_staff_height_mm, abs=0.01)
    measured = [bottom - top for top, bottom in staff_lines_mm(result.pages[0], 148.0)]
    assert measured
    assert all(height == pytest.approx(result.staff_height_mm, abs=0.05) for height in measured)


def test_une_partie_longue_garde_une_portee_lisible(
    long_part_xml: str, config: PipelineConfig
) -> None:
    result = layout(long_part_xml, config=config)
    assert result.page_count >= 2
    assert result.staff_height_mm >= config.min_staff_height_mm
    for svg in result.pages:
        heights = [bottom - top for top, bottom in staff_lines_mm(svg, config.page.width_mm)]
        assert heights
        assert min(heights) >= config.min_staff_height_mm - 0.05


def test_la_musique_est_agrandie_tant_que_le_nombre_de_pages_ne_change_pas(
    long_part_xml: str, config: PipelineConfig
) -> None:
    result = layout(long_part_xml, config=config)
    engraver = VerovioEngraver()
    engraver.load(
        engraving_source(long_part_xml, measures_per_system=None),
        verovio_options(PageGeometry.from_config(config), config=config),
    )
    step = 2 * config.layout_precision_mm / STAFF_MM_PER_UNIT
    assert engraver.page_count(result.unit) == result.page_count
    if result.staff_height_mm < config.max_staff_height_mm - config.layout_precision_mm:
        assert engraver.page_count(result.unit + step) > result.page_count


def test_la_recherche_retient_la_plus_grande_taille_sans_page_supplementaire(
    config: PipelineConfig,
) -> None:
    engraver = FakeEngraver(threshold=9.3)
    result = layout("<score/>", config=config, engraver=engraver)
    precision = config.layout_precision_mm / STAFF_MM_PER_UNIT
    assert 9.3 - precision <= result.unit < 9.3
    assert result.staff_height_mm == pytest.approx(result.unit * STAFF_MM_PER_UNIT)
    assert len(engraver.counted) < 12  # recherche dichotomique, pas balayage


def test_le_graveur_recoit_la_page_a5_et_ses_marges(config: PipelineConfig) -> None:
    engraver = FakeEngraver(threshold=100)
    layout("<score/>", config=config, engraver=engraver)
    options = engraver.options
    assert (options["pageWidth"], options["pageHeight"]) == (1480, 2100)
    assert options["pageMarginTop"] == round(config.music_top_mm * 10)
    assert options["pageMarginLeft"] == round(config.margins.left_mm * 10)


def test_le_graveur_recoit_la_page_a5_horizontale(config: PipelineConfig) -> None:
    engraver = FakeEngraver(threshold=100)
    layout("<score/>", config=config.oriented(Orientation.LANDSCAPE), engraver=engraver)
    assert (engraver.options["pageWidth"], engraver.options["pageHeight"]) == (2100, 1480)


def test_en_horizontal_la_portee_reste_lisible_sur_des_pages_paysage(
    long_part_xml: str, config: PipelineConfig
) -> None:
    landscape = config.oriented(Orientation.LANDSCAPE)
    result = layout(long_part_xml, config=landscape)
    assert result.staff_height_mm >= config.min_staff_height_mm
    for svg in result.pages:
        assert _svg_ratio(svg) == pytest.approx(210.0 / 148.0, abs=0.01)
        heights = [bottom - top for top, bottom in staff_lines_mm(svg, landscape.page.width_mm)]
        assert heights
        assert min(heights) >= config.min_staff_height_mm - 0.05


def test_les_pages_ont_les_proportions_du_a5(long_part_xml: str, config: PipelineConfig) -> None:
    result = layout(long_part_xml, config=config)
    for svg in result.pages:
        assert _svg_ratio(svg) == pytest.approx(148 / 210, rel=1e-3)


def test_la_place_de_l_en_tete_est_reservee(short_part_xml: str, config: PipelineConfig) -> None:
    svg = layout(short_part_xml, config=config).pages[0]
    first_staff_top = staff_lines_mm(svg, config.page.width_mm)[0][0]
    assert first_staff_top >= config.music_top_mm


def test_ni_titre_ni_nom_de_partie_ne_sont_graves(
    short_part_xml: str, config: PipelineConfig
) -> None:
    svg = layout(short_part_xml, config=config).pages[0]
    assert "Trompette" not in svg
    assert "Marche" not in svg


def test_une_taille_minimale_hors_des_capacites_du_graveur_est_bornee(
    short_part_xml: str, config: PipelineConfig
) -> None:
    tiny = dataclasses.replace(config, min_staff_height_mm=1.0, max_staff_height_mm=2.0)
    result = layout(short_part_xml, config=tiny)
    assert result.staff_height_mm >= 1.0


def test_un_document_illisible_est_refuse(config: PipelineConfig) -> None:
    with pytest.raises(LayoutError, match="illisible"):
        layout("ceci n'est pas du MusicXML", config=config)


def test_une_gravure_sans_page_est_refusee(config: PipelineConfig) -> None:
    with pytest.raises(LayoutError, match="aucune page"):
        layout("<score/>", config=config, engraver=FakeEngraver(threshold=100, pages=()))


def test_une_page_sans_portee_n_a_pas_de_lignes() -> None:
    assert staff_lines_mm('<svg xmlns="http://www.w3.org/2000/svg"/>', 148.0) == []


# --- Réglages choisis par le musicien ------------------------------------------------------


def _system_count(pages: tuple[str, ...]) -> int:
    return sum(svg.count('class="system"') for svg in pages)


def _system_starts(musicxml: str) -> dict[str, list[int]]:
    """Par partie, rang (à partir de 1) des mesures qui commencent une ligne."""
    root = ElementTree.fromstring(musicxml)
    return {
        str(part.get("id")): [
            rank
            for rank, measure in enumerate(part.iterfind("measure"), start=1)
            if any(p.get("new-system") == "yes" for p in measure.iterfind("print"))
        ]
        for part in root.iterfind("part")
    }


def test_une_taille_imposee_est_gravee_sans_recherche(config: PipelineConfig) -> None:
    engraver = FakeEngraver(threshold=100)
    settings = LayoutSettings(staff_height_mm=7.2)
    result = layout("<score/>", config=config, engraver=engraver, settings=settings)
    assert result.staff_height_mm == pytest.approx(7.2)
    assert result.unit == pytest.approx(7.2 / STAFF_MM_PER_UNIT)
    assert engraver.counted == []


def test_une_taille_imposee_peut_passer_sous_le_minimum_automatique(
    short_part_xml: str, config: PipelineConfig
) -> None:
    settings = LayoutSettings(staff_height_mm=config.manual_min_staff_height_mm)
    result = layout(short_part_xml, config=config, settings=settings)
    heights = [bottom - top for top, bottom in staff_lines_mm(result.pages[0], 148.0)]
    assert heights
    assert all(h == pytest.approx(config.manual_min_staff_height_mm, abs=0.05) for h in heights)


@pytest.mark.parametrize("height", [4.9, 9.7])
def test_une_taille_hors_des_bornes_est_refusee(config: PipelineConfig, height: float) -> None:
    with pytest.raises(LayoutError, match="portée"):
        layout(
            "<score/>",
            config=config,
            engraver=FakeEngraver(threshold=100),
            settings=LayoutSettings(staff_height_mm=height),
        )


def test_l_espacement_entre_les_lignes_est_transmis_au_graveur(config: PipelineConfig) -> None:
    engraver = FakeEngraver(threshold=100)
    layout("<score/>", config=config, engraver=engraver, settings=LayoutSettings(system_spacing=12))
    assert engraver.options["spacingSystem"] == 12

    layout("<score/>", config=config, engraver=engraver)
    assert engraver.options["spacingSystem"] == config.default_system_spacing


@pytest.mark.parametrize("spacing", [-1, 25])
def test_un_espacement_hors_des_bornes_est_refuse(config: PipelineConfig, spacing: int) -> None:
    with pytest.raises(LayoutError, match="espacement"):
        layout(
            "<score/>",
            config=config,
            engraver=FakeEngraver(threshold=100),
            settings=LayoutSettings(system_spacing=spacing),
        )


def test_sans_reglage_verovio_remplit_les_lignes(config: PipelineConfig) -> None:
    engraver = FakeEngraver(threshold=100)
    layout("<score/>", config=config, engraver=engraver)
    assert engraver.options["breaks"] == "auto"


def test_les_mesures_par_ligne_imposent_les_sauts_de_ligne(config: PipelineConfig) -> None:
    engraver = FakeEngraver(threshold=100)
    settings = LayoutSettings(measures_per_system=3)
    layout(build_score_xml(measures=7), config=config, engraver=engraver, settings=settings)
    assert engraver.options["breaks"] == "line"
    assert list(_system_starts(engraver.source).values()) == [[4, 7]]


def test_chaque_ligne_porte_le_nombre_de_mesures_demande(config: PipelineConfig) -> None:
    settings = LayoutSettings(measures_per_system=4)
    result = layout(build_score_xml(measures=24), config=config, settings=settings)
    assert _system_count(result.pages) == 6


@pytest.mark.parametrize("measures", [0, 13])
def test_un_nombre_de_mesures_par_ligne_hors_des_bornes_est_refuse(
    config: PipelineConfig, measures: int
) -> None:
    with pytest.raises(LayoutError, match="mesures par ligne"):
        layout(
            "<score/>",
            config=config,
            engraver=FakeEngraver(threshold=100),
            settings=LayoutSettings(measures_per_system=measures),
        )


def test_la_source_gravee_ignore_les_sauts_de_la_partition_d_origine() -> None:
    root = ElementTree.fromstring(build_score_xml(measures=6))
    measures = root.findall("part/measure")
    measures[2].insert(0, ElementTree.Element("print", {"new-system": "yes"}))
    measures[4].insert(0, ElementTree.Element("print", {"new-page": "yes"}))
    source = engraving_source(
        ElementTree.tostring(root, encoding="unicode"), measures_per_system=None
    )
    assert list(_system_starts(source).values()) == [[]]
    assert 'new-page="yes"' not in source


def test_la_source_gravee_coupe_chaque_partie_aux_memes_mesures() -> None:
    xml = build_score_xml(measures=5, part_names=("Trompette Sib 1", "Trombone 1"))
    root = ElementTree.fromstring(xml)
    root.find("part/measure[3]").insert(0, ElementTree.Element("print"))  # type: ignore[union-attr]
    source = engraving_source(ElementTree.tostring(root, encoding="unicode"), measures_per_system=2)
    starts = _system_starts(source)
    assert list(starts.values()) == [[3, 5], [3, 5]]
    third = ElementTree.fromstring(source).find("part/measure[3]")
    assert third is not None
    assert len(third.findall("print")) == 1  # le <print> existant est complété, pas doublé


def test_la_source_gravee_masque_les_noms_de_partie() -> None:
    root = ElementTree.fromstring(build_score_xml())
    score_part = root.find("part-list/score-part")
    assert score_part is not None
    ElementTree.SubElement(score_part, "part-abbreviation").text = "Tp."
    source = ElementTree.fromstring(
        engraving_source(ElementTree.tostring(root, encoding="unicode"), measures_per_system=None)
    )
    names = source.findall("part-list/score-part/part-name")
    assert names
    assert all(name.get("print-object") == "no" for name in names)
    assert source.find("part-list/score-part/part-abbreviation") is None


# --- Tout sur une seule page -----------------------------------------------------------------


class SpacingEngraver(FakeEngraver):
    """Graveur simulé dont la plus grande taille sur une page dépend de l'espacement chargé."""

    def __init__(self, largest: dict[int, float]) -> None:
        super().__init__(threshold=0)
        self.largest = largest  # par rang d'espacement, du plus aéré au plus serré

    def load(self, musicxml: str, options: VerovioOptions) -> None:
        super().load(musicxml, options)
        spacings = [spacing.verovio_options() for spacing in PipelineConfig().single_page_spacings]
        rank = next(i for i, wanted in enumerate(spacings) if wanted.items() <= options.items())
        self.threshold = self.largest.get(rank, 0)


SINGLE_PAGE = LayoutSettings(single_page=True)
DENSE = (("C5", 0.25), ("E5", 0.25), ("G5", 0.25), ("E5", 0.25)) * 4


@pytest.mark.parametrize("orientation", list(Orientation))
def test_une_partie_de_deux_pages_tient_sur_une_seule(
    config: PipelineConfig, orientation: Orientation
) -> None:
    oriented = config.oriented(orientation)
    xml = build_score_xml(measures=40, pattern=DENSE)
    assert layout(xml, config=oriented).page_count == 2
    result = layout(xml, config=oriented, settings=SINGLE_PAGE)
    assert result.page_count == 1
    assert result.staff_height_mm >= config.single_page_min_staff_height_mm
    # une portée par mesure : celles d'une même ligne sont à la même hauteur
    staves = sorted(set(staff_lines_mm(result.pages[0], oriented.page.width_mm)))
    assert staves[-1][1] <= oriented.page.height_mm - config.margins.bottom_mm + 0.05
    assert all(after[0] > before[1] for before, after in pairwise(staves))


def test_une_seule_page_agrandit_la_musique_en_serrant_les_notes(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=30, pattern=DENSE)
    airy = dataclasses.replace(config, single_page_spacings=config.single_page_spacings[:1])
    assert (
        layout(xml, config=config, settings=SINGLE_PAGE).staff_height_mm
        > layout(xml, config=airy, settings=SINGLE_PAGE).staff_height_mm
    )


def test_une_partie_courte_garde_l_espacement_ordinaire(
    short_part_xml: str, config: PipelineConfig
) -> None:
    ordinary = layout(short_part_xml, config=config)
    single = layout(short_part_xml, config=config, settings=SINGLE_PAGE)
    assert single.unit == ordinary.unit
    width = config.page.width_mm
    assert [staff_lines_mm(page, width) for page in single.pages] == [
        staff_lines_mm(page, width) for page in ordinary.pages
    ]


def test_a_taille_presque_egale_l_espacement_le_plus_aere_est_retenu(
    config: PipelineConfig,
) -> None:
    tightest = len(config.single_page_spacings) - 1
    engraver = SpacingEngraver({0: 6.0, 1: 7.9, 2: 7.95, tightest: 8.0})
    result = layout("<score/>", config=config, engraver=engraver, settings=SINGLE_PAGE)
    assert engraver.options["spacingLinear"] == config.single_page_spacings[1].linear
    assert engraver.options["spacingSystem"] == config.single_page_spacings[1].system
    assert 7.9 - config.layout_precision_mm / STAFF_MM_PER_UNIT <= result.unit < 7.9


def test_une_seule_page_calcule_aussi_les_autres_reglages(config: PipelineConfig) -> None:
    settings = LayoutSettings(9.0, 20, 1, single_page=True)
    engraver = SpacingEngraver({len(config.single_page_spacings) - 1: 6.0})
    result = layout("<score/>", config=config, engraver=engraver, settings=settings)
    assert engraver.options["breaks"] == "auto"
    assert result.unit < 6.0


def test_une_partie_trop_longue_pour_une_page_garde_la_gravure_automatique(
    config: PipelineConfig,
) -> None:
    xml = build_score_xml(measures=200, pattern=DENSE)
    result = layout(xml, config=config, settings=SINGLE_PAGE)
    assert result.page_count > 1
    assert result == layout(xml, config=config)
