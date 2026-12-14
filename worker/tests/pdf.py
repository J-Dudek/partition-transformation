# PyMuPDF n'est que partiellement typé : il n'est lu qu'ici, derrière des types précis.
# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false
# pyright: reportUnknownVariableType=false
"""Lecture des PDF produits, pour les assertions des tests, et PDF d'éditeur à reconnaître."""

from collections.abc import Sequence
from dataclasses import dataclass

import cairosvg
import pymupdf

_A4_PT = (595.0, 842.0)
_MARGIN_PT = 30.0
_HEADER_PT = 80.0


@dataclass(frozen=True)
class PdfPage:
    width_pt: float
    height_pt: float
    text: str


def read_pages(data: bytes) -> tuple[PdfPage, ...]:
    with pymupdf.Document(stream=data, filetype="pdf") as document:
        return tuple(
            PdfPage(float(page.rect.width), float(page.rect.height), str(page.get_text()))
            for page in document
        )


@dataclass(frozen=True)
class PrintedPart:
    """Partie imprimée par un éditeur : sa musique gravée (une page SVG), le titre du morceau et
    le nom de la partie."""

    svg: str
    title: str
    label: str


def part_sheets(sheets: Sequence[Sequence[PrintedPart]]) -> bytes:
    """PDF A4 d'un jeu de parties : sur chaque feuille, les parties données l'une sous l'autre (à
    découper), chacune sous son en-tête, titre centré en grand et nom de la partie à gauche."""
    width, height = _A4_PT
    with pymupdf.open() as document:
        for sheet in sheets:
            page = document.new_page(width=width, height=height)
            band = height / len(sheet)
            for position, part in enumerate(sheet):
                top = position * band
                title_width = pymupdf.get_text_length(part.title, fontname="tiro", fontsize=22)
                page.insert_text(
                    ((width - title_width) / 2, top + 40), part.title, fontname="tiro", fontsize=22
                )
                page.insert_text((40, top + 62), part.label, fontname="tiro", fontsize=13)
                with pymupdf.open("pdf", cairosvg.svg2pdf(bytestring=part.svg.encode())) as music:
                    area = pymupdf.Rect(
                        _MARGIN_PT,
                        top + _HEADER_PT,
                        width - _MARGIN_PT,
                        top + band - _MARGIN_PT / 3,
                    )
                    page.show_pdf_page(area, music, 0)
        return document.tobytes()
