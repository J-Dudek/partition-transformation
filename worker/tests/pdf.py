# PyMuPDF n'est que partiellement typé : il n'est lu qu'ici, derrière des types précis.
# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false
# pyright: reportUnknownVariableType=false
"""Lecture des PDF produits, pour les assertions des tests."""

from dataclasses import dataclass

import pymupdf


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
