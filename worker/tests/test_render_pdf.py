# PyMuPDF n'est que partiellement typé : ses types inconnus sont tolérés dans ce fichier.
# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false
# pyright: reportUnknownVariableType=false
import dataclasses
from typing import Any, cast

import numpy as np
import pymupdf
import pytest

from pipeline.config import DEFAULT_CONFIG, MM_PER_INCH, Orientation, PipelineConfig, mm_to_pt
from pipeline.errors import RenderError
from pipeline.instruments import get_instrument
from pipeline.layout import LayoutResult, layout
from pipeline.metadata import ScoreMetadata
from pipeline.preprocess import estimate_staff_scale
from pipeline.render_pdf import PageHeader, render_pdf

_DPI = 300


@pytest.fixture(scope="module")
def long_layout(long_part_xml: str) -> LayoutResult:
    return layout(long_part_xml, config=DEFAULT_CONFIG)


@pytest.fixture(scope="module")
def short_layout(short_part_xml: str) -> LayoutResult:
    return layout(short_part_xml, config=DEFAULT_CONFIG)


HEADER = PageHeader(
    title="Aux Champs-Élysées",
    part_label="Trompette Sib 2",
    composer="M. Wilsh",
    arranger="J. Dupont",
)


def _open(data: bytes) -> pymupdf.Document:
    return pymupdf.Document(stream=data, filetype="pdf")


def _span(page: pymupdf.Page, start: str) -> dict[str, Any]:
    """Le morceau de texte de la page qui commence par `start` (police, taille, position)."""
    blocks = cast(dict[str, Any], page.get_text("dict"))["blocks"]
    spans = [span for block in blocks for line in block.get("lines", []) for span in line["spans"]]
    return next(span for span in spans if span["text"].startswith(start))


def _header_spans(page: pymupdf.Page) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    """Titre, compositeur et instrument de l'en-tête `HEADER`."""
    return _span(page, "Aux Champs"), _span(page, "M. Wilsh"), _span(page, "Trompette")


def _gray(page: pymupdf.Page) -> np.ndarray:
    pixmap = page.get_pixmap(dpi=_DPI, colorspace=pymupdf.csGRAY, alpha=False)
    raw = np.frombuffer(pixmap.samples, dtype=np.uint8)
    return raw.reshape(pixmap.height, pixmap.stride)[:, : pixmap.width]


def test_chaque_page_est_au_format_a5(long_layout: LayoutResult, config: PipelineConfig) -> None:
    document = _open(render_pdf(long_layout, HEADER, config=config).data)
    assert document.page_count == long_layout.page_count
    for page in document:
        assert page.rect.width == pytest.approx(419.53, abs=0.01)
        assert page.rect.height == pytest.approx(595.28, abs=0.01)


def test_en_horizontal_chaque_page_est_un_a5_paysage_avec_en_tete(
    short_part_xml: str, config: PipelineConfig
) -> None:
    landscape = config.oriented(Orientation.LANDSCAPE)
    engraved = layout(short_part_xml, config=landscape)
    document = _open(render_pdf(engraved, HEADER, config=landscape).data)
    for page in document:
        assert page.rect.width == pytest.approx(595.28, abs=0.01)
        assert page.rect.height == pytest.approx(419.53, abs=0.01)
        text = page.get_text()
        assert "Aux Champs-Élysées" in text
        assert "Trompette Sib 2" in text
    gray = _gray(document[0])
    ink_cols = np.nonzero(gray < 128)[1]
    assert (ink_cols.max() - ink_cols.min()) / gray.shape[1] > 0.85  # musique sur toute la largeur


def test_l_en_tete_figure_sur_chaque_page(
    long_layout: LayoutResult, config: PipelineConfig
) -> None:
    rendered = render_pdf(long_layout, HEADER, config=config)
    document = _open(rendered.data)
    assert rendered.page_count == document.page_count
    for page in document:
        text = page.get_text()
        assert "Aux Champs-Élysées" in text
        assert "Trompette Sib 2" in text
    first_page = document[0].get_text()
    assert "M. Wilsh" in first_page
    assert "arr. J. Dupont" in first_page


def test_les_pages_sont_numerotees_quand_il_y_en_a_plusieurs(
    long_layout: LayoutResult, short_layout: LayoutResult, config: PipelineConfig
) -> None:
    several = _open(render_pdf(long_layout, HEADER, config=config).data)
    total = several.page_count
    for number in range(1, total + 1):
        assert f"{number}/{total}" in several[number - 1].get_text()
    single = _open(render_pdf(short_layout, HEADER, config=config).data)
    assert "1/1" not in single[0].get_text()


def test_la_hauteur_de_portee_imprimee_respecte_le_minimum(
    long_layout: LayoutResult, config: PipelineConfig
) -> None:
    document = _open(render_pdf(long_layout, HEADER, config=config).data)
    for page in document:
        binary = np.where(_gray(page) < 128, 0, 255).astype(np.uint8)
        scale = estimate_staff_scale(binary)
        staff_mm = 4 * scale.interline_px / _DPI * MM_PER_INCH
        assert staff_mm >= config.min_staff_height_mm - 0.1
        assert staff_mm == pytest.approx(long_layout.staff_height_mm, abs=0.15)


def test_la_musique_occupe_la_page(long_layout: LayoutResult, config: PipelineConfig) -> None:
    page = _open(render_pdf(long_layout, HEADER, config=config).data)[0]
    ink_rows, ink_cols = np.nonzero(_gray(page) < 128)
    height, width = _gray(page).shape
    assert (ink_cols.max() - ink_cols.min()) / width > 0.85
    assert (ink_rows.max() - ink_rows.min()) / height > 0.85


@pytest.mark.parametrize("orientation", list(Orientation))
def test_l_en_tete_tient_sur_une_ligne(
    short_part_xml: str, config: PipelineConfig, orientation: Orientation
) -> None:
    oriented = config.oriented(orientation)
    engraved = layout(short_part_xml, config=oriented)
    page = _open(render_pdf(engraved, HEADER, config=oriented).data)[0]
    title, credits, label = _header_spans(page)
    left = mm_to_pt(oriented.margins.left_mm)
    right = page.rect.width - mm_to_pt(oriented.margins.right_mm)

    assert {round(span["origin"][1], 1) for span in (title, credits, label)} == {
        round(title["origin"][1], 1)
    }
    # titre à gauche ; compositeur, puis instrument et pupitre à l'extrême droite
    assert title["bbox"][0] == pytest.approx(left, abs=1)
    assert label["bbox"][2] == pytest.approx(right, abs=1)
    assert title["bbox"][2] < credits["bbox"][0] < credits["bbox"][2] < label["bbox"][0]
    assert credits["text"] == "M. Wilsh · arr. J. Dupont"
    # titre en grand, instrument plus grand que le compositeur
    assert title["size"] > label["size"] > credits["size"]
    # au-dessus de la musique
    assert max(span["bbox"][3] for span in (title, credits, label)) <= mm_to_pt(
        oriented.music_top_mm
    )


def test_un_long_compositeur_est_tronque_avant_le_titre(
    short_layout: LayoutResult, config: PipelineConfig
) -> None:
    header = dataclasses.replace(
        HEADER, composer="Wolfgang Amadeus Mozart, Ludwig van Beethoven et Joseph Haydn"
    )
    page = _open(render_pdf(short_layout, header, config=config).data)[0]
    reference = _open(render_pdf(short_layout, HEADER, config=config).data)[0]
    title, credits, label = _span(page, "Aux Champs"), _span(page, "Wolfgang"), _span(page, "Tromp")
    assert title["text"] == "Aux Champs-Élysées"
    assert title["size"] == _span(reference, "Aux Champs")["size"]
    assert credits["text"].endswith("...")
    assert title["bbox"][2] < credits["bbox"][0] < credits["bbox"][2] < label["bbox"][0]


def test_un_titre_trop_long_est_reduit_puis_tronque_sans_cacher_l_instrument(
    short_layout: LayoutResult, config: PipelineConfig
) -> None:
    long_title = "Grande fantaisie sur des airs populaires pour fanfare et batterie " * 2
    header = PageHeader(title=long_title.strip(), part_label="Trompette Sib 2")
    page = _open(render_pdf(short_layout, header, config=config).data)[0]
    title, label = _span(page, "Grande fantaisie"), _span(page, "Trompette")
    assert title["text"].endswith("...")
    assert title["size"] >= label["size"]  # réduit, mais jamais plus petit que l'instrument
    assert title["bbox"][2] < label["bbox"][0]
    assert label["text"] == "Trompette Sib 2"
    assert label["bbox"][2] <= page.rect.width


def test_les_informations_du_document_pdf_sont_renseignees(
    short_layout: LayoutResult, config: PipelineConfig
) -> None:
    info = _open(render_pdf(short_layout, HEADER, config=config).data).metadata
    assert info is not None
    assert info["title"] == "Aux Champs-Élysées"
    assert info["subject"] == "Trompette Sib 2"


def test_l_en_tete_se_construit_depuis_les_metadonnees() -> None:
    metadata = ScoreMetadata(
        title="Marche",
        composer="Anonyme",
        arranger=None,
        part_name="Trompette 2",
        instrument=get_instrument("trompette-sib"),
        pupitre=2,
    )
    header = PageHeader.from_metadata(metadata)
    assert header == PageHeader("Marche", "Trompette Sib 2", "Anonyme", None)


def test_le_convertisseur_svg_est_injectable(config: PipelineConfig) -> None:
    calls: list[str] = []

    def blank_pdf(svg: str) -> bytes:
        calls.append(svg)
        document = pymupdf.Document()
        document.new_page(width=100, height=141)
        return document.tobytes()

    result = LayoutResult(pages=("<svg>1</svg>", "<svg>2</svg>"), unit=9.0, staff_height_mm=7.2)
    document = _open(render_pdf(result, HEADER, config=config, svg_to_pdf=blank_pdf).data)
    assert calls == ["<svg>1</svg>", "<svg>2</svg>"]
    assert document.page_count == 2


def test_une_conversion_svg_en_echec_est_une_erreur(config: PipelineConfig) -> None:
    def broken(svg: str) -> bytes:
        raise ValueError("SVG invalide")

    result = LayoutResult(pages=("<svg/>",), unit=9.0, staff_height_mm=7.2)
    with pytest.raises(RenderError, match="PDF"):
        render_pdf(result, HEADER, config=config, svg_to_pdf=broken)


def test_une_mise_en_page_vide_est_refusee(config: PipelineConfig) -> None:
    empty = LayoutResult(pages=(), unit=9.0, staff_height_mm=7.2)
    with pytest.raises(RenderError, match="aucune page"):
        render_pdf(empty, HEADER, config=config)
