# PyMuPDF n'est que partiellement typé : ses types inconnus ne sont tolérés que dans ce module.
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false
"""Étape `render_pdf` : assemble les pages gravées en un PDF au format de page.

Chaque page SVG est convertie en PDF vectoriel (cairosvg, les signes musicaux écrits en texte
étant d'abord remplacés par leur tracé : voir `music_text`), posée sur une page A5, puis
reçoit l'en-tête et, s'il y a plusieurs pages, leur numéro. L'en-tête tient sur une ligne :
le titre en grand à gauche ; à l'extrême droite l'instrument et le pupitre, précédés du
compositeur en plus petit.
"""

import dataclasses
from collections.abc import Callable
from dataclasses import dataclass
from typing import Self

import cairosvg
import pymupdf

from pipeline.config import DEFAULT_CONFIG, PipelineConfig, mm_to_pt
from pipeline.errors import RenderError
from pipeline.layout import LayoutResult
from pipeline.metadata import ScoreMetadata
from pipeline.music_text import outline_music_text

SvgToPdf = Callable[[str], bytes]

_FONT = "helv"
_FONT_BOLD = "hebo"
_FONT_ITALIC = "heit"
_PAGE_NUMBER_SIZE = 8.0
_ELLIPSIS = "..."  # « … » est absent de l'encodage des polices PDF standard

_GAP_PT = 10.0  # entre le titre, le compositeur et l'instrument
_LABEL_SHARE = 0.4  # part de la ligne au plus pour l'instrument et le pupitre
_TITLE_SHARE = 0.6  # part du reste toujours laissée au titre face au compositeur
_BASELINE = 0.65  # ligne de base, en fraction de la bande d'en-tête depuis son haut


@dataclass(frozen=True)
class _Text:
    text: str
    font: str
    size: float

    @property
    def width(self) -> float:
        return pymupdf.get_text_length(self.text, fontname=self.font, fontsize=self.size)

    def draw(self, page: pymupdf.Page, x: float, baseline: float) -> None:
        page.insert_text((x, baseline), self.text, fontname=self.font, fontsize=self.size)


@dataclass(frozen=True)
class _Style:
    font: str
    size: float
    minimum: float

    def text(self, text: str) -> _Text:
        return _Text(text, self.font, self.size)

    def fit(self, text: str, width: float) -> _Text:
        """Réduit la taille jusqu'au minimum pour tenir dans `width`, puis tronque le texte."""
        fitted = self.text(text)
        while fitted.size > self.minimum and fitted.width > width:
            fitted = dataclasses.replace(fitted, size=max(fitted.size - 0.5, self.minimum))
        while len(fitted.text) > 1 and fitted.width > width:
            shorter = fitted.text.removesuffix(_ELLIPSIS)[:-1].rstrip() + _ELLIPSIS
            fitted = dataclasses.replace(fitted, text=shorter)
        return fitted


_LABEL = _Style(_FONT_BOLD, size=12.0, minimum=9.0)
_TITLE = _Style(_FONT_BOLD, size=15.0, minimum=_LABEL.size)  # jamais plus petit que l'instrument
_CREDITS = _Style(_FONT_ITALIC, size=8.5, minimum=7.0)


@dataclass(frozen=True)
class PageHeader:
    title: str
    part_label: str
    composer: str | None = None
    arranger: str | None = None

    @classmethod
    def from_metadata(cls, metadata: ScoreMetadata) -> Self:
        return cls(metadata.title, metadata.part_label, metadata.composer, metadata.arranger)

    @property
    def credits(self) -> str:
        """« M. Wilsh · arr. J. Dupont »."""
        parts = [self.composer or "", f"arr. {self.arranger}" if self.arranger else ""]
        return " · ".join(part for part in parts if part)


@dataclass(frozen=True)
class RenderedPdf:
    data: bytes
    page_count: int


def cairo_svg_to_pdf(svg: str) -> bytes:
    """Convertisseur réel : SVG de Verovio → PDF vectoriel d'une page."""
    data = cairosvg.svg2pdf(bytestring=outline_music_text(svg).encode("utf-8"))
    if data is None:
        raise ValueError("cairosvg n'a rien produit")
    return data


def render_pdf(
    layout: LayoutResult,
    header: PageHeader,
    *,
    config: PipelineConfig = DEFAULT_CONFIG,
    svg_to_pdf: SvgToPdf = cairo_svg_to_pdf,
) -> RenderedPdf:
    if not layout.pages:
        raise RenderError("La mise en page ne contient aucune page.")
    output = pymupdf.Document()
    total = len(layout.pages)
    for number, svg in enumerate(layout.pages, start=1):
        page = output.new_page(width=config.page.width_pt, height=config.page.height_pt)
        _place_music(page, svg, svg_to_pdf)
        _draw_header(page, header, config)
        if total > 1:
            _draw_page_number(page, f"{number}/{total}", config)
    output.set_metadata(
        {"title": header.title, "subject": header.part_label, "author": header.credits}
    )
    data = output.tobytes(garbage=3, deflate=True)
    output.close()
    return RenderedPdf(data=data, page_count=total)


def _place_music(page: pymupdf.Page, svg: str, svg_to_pdf: SvgToPdf) -> None:
    try:
        source = pymupdf.Document(stream=svg_to_pdf(svg), filetype="pdf")
    except Exception as error:  # le convertisseur est injectable : toute erreur est un échec
        raise RenderError("Le PDF n'a pas pu être produit à partir de la gravure.") from error
    with source:
        page.show_pdf_page(page.rect, source, 0, keep_proportion=True)


def _draw_header(page: pymupdf.Page, header: PageHeader, config: PipelineConfig) -> None:
    """Titre à gauche ; compositeur puis instrument et pupitre à droite, sur une même ligne.

    Place d'abord l'instrument, jamais masqué ; le titre passe ensuite avant le compositeur,
    qui est tronqué le premier.
    """
    left = mm_to_pt(config.margins.left_mm)
    right = page.rect.width - mm_to_pt(config.margins.right_mm)
    baseline = mm_to_pt(config.margins.top_mm + _BASELINE * config.header_height_mm)
    width = right - left

    label = _LABEL.fit(header.part_label, _LABEL_SHARE * width)
    label.draw(page, right - label.width, baseline)
    room = width - label.width - _GAP_PT
    credits_width = _CREDITS.text(header.credits).width + _GAP_PT if header.credits else 0.0
    title = _TITLE.fit(header.title, max(room - credits_width, _TITLE_SHARE * room))
    title.draw(page, left, baseline)
    if header.credits:
        credits = _CREDITS.fit(header.credits, room - title.width - _GAP_PT)
        credits.draw(page, right - label.width - _GAP_PT - credits.width, baseline)


def _draw_page_number(page: pymupdf.Page, text: str, config: PipelineConfig) -> None:
    text_width = pymupdf.get_text_length(text, fontname=_FONT, fontsize=_PAGE_NUMBER_SIZE)
    baseline = page.rect.height - mm_to_pt(config.margins.bottom_mm) * 0.35
    page.insert_text(
        ((page.rect.width - text_width) / 2, baseline),
        text,
        fontname=_FONT,
        fontsize=_PAGE_NUMBER_SIZE,
    )
