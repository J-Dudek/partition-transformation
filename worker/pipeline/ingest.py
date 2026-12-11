# PyMuPDF n'est que partiellement typé : ses types inconnus ne sont tolérés que dans ce module.
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false
"""Étape `ingest` : transforme un fichier déposé (PDF ou photo) en pages en niveaux de gris."""

import io
from dataclasses import dataclass
from enum import StrEnum

import numpy as np
import pymupdf
from numpy.typing import NDArray
from PIL import Image, ImageOps, ImageSequence, UnidentifiedImageError

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.errors import IngestError

_HEIF_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}
_IMAGE_SIGNATURES = (
    b"\x89PNG\r\n\x1a\n",
    b"\xff\xd8\xff",
    b"II*\x00",
    b"MM\x00*",
    b"BM",
    b"GIF8",
)


class SourceKind(StrEnum):
    PDF = "pdf"
    IMAGE = "image"


@dataclass(frozen=True)
class PageImage:
    index: int
    pixels: NDArray[np.uint8]
    """Niveaux de gris, 0 = noir, 255 = blanc, forme (hauteur, largeur)."""
    dpi: float | None


@dataclass(frozen=True)
class IngestResult:
    kind: SourceKind
    pages: tuple[PageImage, ...]
    title: str | None = None
    """Titre inscrit dans les propriétés d'un PDF, comme dans ceux que produit l'application."""


def ingest(data: bytes, *, config: PipelineConfig = DEFAULT_CONFIG) -> IngestResult:
    """Lit un fichier déposé, reconnu par son contenu et non par son extension."""
    if not data:
        raise IngestError("Le fichier déposé est vide.")
    if data.startswith(b"%PDF-"):
        return _read_pdf(data, config)
    if data[4:8] == b"ftyp" and data[8:12] in _HEIF_BRANDS:
        raise IngestError(
            "Les photos HEIC (iPhone) ne sont pas prises en charge : "
            "exportez-les en JPEG avant de les déposer."
        )
    if data.startswith(_IMAGE_SIGNATURES) or _is_webp(data):
        return IngestResult(SourceKind.IMAGE, _read_image(data, config))
    raise IngestError(
        "Ce format de fichier n'est pas pris en charge : déposez un PDF ou une photo."
    )


def _is_webp(data: bytes) -> bool:
    return data.startswith(b"RIFF") and data[8:12] == b"WEBP"


def _read_pdf(data: bytes, config: PipelineConfig) -> IngestResult:
    try:
        document = pymupdf.Document(stream=data, filetype="pdf")
    except (pymupdf.FileDataError, RuntimeError, ValueError) as error:
        raise IngestError("Le PDF est illisible ou endommagé.") from error
    with document:
        if document.needs_pass:
            raise IngestError("Le PDF est protégé par mot de passe : déposez une version libre.")
        if document.page_count == 0:
            raise IngestError("Le PDF est illisible ou endommagé.")
        _check_page_count(document.page_count, config)
        zoom = config.raster_dpi / 72.0
        pages: list[PageImage] = []
        for index in range(document.page_count):
            page = document.load_page(index)
            width, height = page.rect.width * zoom, page.rect.height * zoom
            _check_pixel_count(width * height, config)
            pixmap = page.get_pixmap(dpi=config.raster_dpi, colorspace=pymupdf.csGRAY, alpha=False)
            raw = np.frombuffer(pixmap.samples, dtype=np.uint8)
            pixels = raw.reshape(pixmap.height, pixmap.stride)[:, : pixmap.width].copy()
            pages.append(PageImage(index=index, pixels=pixels, dpi=float(config.raster_dpi)))
        return IngestResult(SourceKind.PDF, tuple(pages), title=_document_title(document))


def _document_title(document: pymupdf.Document) -> str | None:
    title: object = (document.metadata or {}).get("title")
    if not isinstance(title, str):
        return None
    return " ".join(title.split()) or None


def _read_image(data: bytes, config: PipelineConfig) -> tuple[PageImage, ...]:
    try:
        image = Image.open(io.BytesIO(data))
        _check_page_count(getattr(image, "n_frames", 1), config)
        _check_pixel_count(image.width * image.height, config)
        pages = tuple(
            PageImage(index=index, pixels=_to_gray(frame), dpi=_dpi(image))
            for index, frame in enumerate(ImageSequence.Iterator(image))
        )
    except Image.DecompressionBombError as error:
        raise IngestError("L'image est trop grande pour être traitée.") from error
    except (UnidentifiedImageError, OSError, SyntaxError) as error:
        raise IngestError("L'image est illisible ou endommagée.") from error
    return pages


def _to_gray(frame: Image.Image) -> NDArray[np.uint8]:
    oriented = ImageOps.exif_transpose(frame)
    if oriented.mode in {"RGBA", "LA", "PA"} or "transparency" in oriented.info:
        rgba = oriented.convert("RGBA")
        background = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        oriented = Image.alpha_composite(background, rgba)
    return np.asarray(oriented.convert("L"), dtype=np.uint8).copy()


def _dpi(image: Image.Image) -> float | None:
    value: object = image.info.get("dpi")
    if isinstance(value, tuple) and value:
        first: object = value[0]  # pyright: ignore[reportUnknownVariableType]
        if isinstance(first, int | float) and first > 1:
            return float(first)
    return None


def _check_page_count(count: int, config: PipelineConfig) -> None:
    if count > config.max_pages:
        raise IngestError(
            f"Le fichier contient {count} pages : la limite est de {config.max_pages}."
        )


def _check_pixel_count(pixels: float, config: PipelineConfig) -> None:
    if pixels > config.max_image_pixels:
        raise IngestError("L'image est trop grande pour être traitée.")
