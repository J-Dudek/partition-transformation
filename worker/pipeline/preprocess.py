"""Étape `preprocess` : nettoie chaque page avant la reconnaissance musicale.

Correction de l'éclairage (ombres des photos), binarisation, redressement des portées,
mesure de l'interligne, séparation des parties imprimées l'une sous l'autre et mise à l'échelle
attendue par Audiveris.
"""

import itertools
import math
from collections.abc import Sequence
from dataclasses import dataclass

import cv2
import numpy as np
from numpy.typing import NDArray

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.errors import PreprocessError
from pipeline.ingest import PageImage

_MAX_SKEW_DEG = 15.0
_MAX_THRESHOLD = 190
_MIN_INK_RATIO = 0.001
_STAFF_GAPS = 4
_STAFF_LINES = 5
_MIN_STAFF_CROSSINGS_PER_COLUMN = 0.3
_MIN_LINE_WIDTH = 0.2  # part de la largeur de la page couverte par une ligne de portée
_LINE_SPACING_TOLERANCE = 0.25  # écart admis entre deux lignes d'une portée, en interlignes
_MAX_BLANK_ROW_INK = 0.002  # une rangée de papier peut garder quelques points de bruit

GrayImage = NDArray[np.uint8]


@dataclass(frozen=True)
class StaffScale:
    interline_px: float
    """Distance entre deux lignes consécutives d'une portée, d'axe à axe."""
    line_thickness_px: float

    @property
    def staff_height_px(self) -> float:
        return 4 * self.interline_px + self.line_thickness_px


@dataclass(frozen=True)
class Staff:
    """Portée repérée sur une page : rangées de sa première et de sa dernière ligne."""

    top: float
    bottom: float


@dataclass(frozen=True)
class PreprocessedPage:
    index: int
    """Page d'origine : une page qui porte plusieurs parties l'une sous l'autre en donne une
    image par partie, de même index."""
    pixels: GrayImage
    """Image binaire (0 = encre, 255 = papier), redressée et mise à l'échelle."""
    skew_deg: float
    """Inclinaison mesurée sur la page d'origine (sens trigonométrique)."""
    scale: StaffScale
    """Interligne mesuré sur l'image produite."""
    resize_factor: float
    original: bytes
    """Même cadrage en niveaux de gris (JPEG redressé, ombres effacées, réduit pour l'aperçu) :
    l'interface le montre à côté de la gravure."""


@dataclass(frozen=True)
class PreprocessResult:
    pages: tuple[PreprocessedPage, ...]
    skipped: tuple[int, ...]
    """Index des pages sans portée (couverture, page blanche…)."""


def preprocess(
    pages: Sequence[PageImage], *, config: PipelineConfig = DEFAULT_CONFIG
) -> PreprocessResult:
    processed: list[PreprocessedPage] = []
    skipped: list[int] = []
    for page in pages:
        try:
            processed.extend(_preprocess_page(page, config))
        except PreprocessError:
            skipped.append(page.index)
    if not processed:
        raise PreprocessError(
            "Aucune portée n'a été détectée : vérifiez que la photo est nette, "
            "bien éclairée et prise de face."
        )
    return PreprocessResult(pages=tuple(processed), skipped=tuple(skipped))


def _preprocess_page(page: PageImage, config: PipelineConfig) -> list[PreprocessedPage]:
    gray = normalize_illumination(page.pixels)
    binary = binarize(gray)
    if float((binary == 0).mean()) < _MIN_INK_RATIO:
        raise PreprocessError("Page blanche.")
    skew = estimate_skew(binary)
    if abs(skew) >= 0.05:
        gray = _rotate_expanded(gray, -skew)
        binary = binarize(gray)
    scale = estimate_staff_scale(binary)
    return [
        _scaled(page.index, gray[top:bottom], skew, scale, config)
        for top, bottom in section_bounds(binary, scale, config)
    ]


def _scaled(
    index: int, gray: GrayImage, skew: float, scale: StaffScale, config: PipelineConfig
) -> PreprocessedPage:
    """Met l'image à l'interligne attendu par Audiveris, sans dépasser la taille qu'il accepte,
    et en garde un aperçu pour l'interface."""
    original = _preview(gray, config)
    factor = 1.0
    if not config.omr_min_interline_px <= scale.interline_px <= config.omr_max_interline_px:
        factor = config.omr_target_interline_px / scale.interline_px
    factor = min(factor, math.sqrt(config.omr_max_pixels / gray.size))
    if factor != 1.0:
        height, width = gray.shape
        size = (max(1, math.floor(width * factor)), max(1, math.floor(height * factor)))
        interpolation = cv2.INTER_CUBIC if factor > 1 else cv2.INTER_AREA
        gray = np.asarray(cv2.resize(gray, size, interpolation=interpolation), dtype=np.uint8)
    binary = binarize(gray)
    return PreprocessedPage(
        index=index,
        pixels=binary,
        skew_deg=skew,
        scale=estimate_staff_scale(binary),
        resize_factor=factor,
        original=original,
    )


def _preview(gray: GrayImage, config: PipelineConfig) -> bytes:
    """Image réduite à la largeur de l'aperçu (jamais agrandie), en JPEG."""
    height, width = gray.shape
    if width > config.original_preview_width_px:
        size = (
            config.original_preview_width_px,
            max(1, round(height * config.original_preview_width_px / width)),
        )
        gray = np.asarray(cv2.resize(gray, size, interpolation=cv2.INTER_AREA), dtype=np.uint8)
    _, encoded = cv2.imencode(
        ".jpg", gray, [cv2.IMWRITE_JPEG_QUALITY, config.original_jpeg_quality]
    )
    return encoded.tobytes()


def section_bounds(
    binary: GrayImage, scale: StaffScale, config: PipelineConfig = DEFAULT_CONFIG
) -> list[tuple[int, int]]:
    """Rangées [début, fin) de chaque partie imprimée sur la page : une seule, le plus souvent.

    Deux parties imprimées l'une sous l'autre (deux A5 sur un A4) sont séparées par l'en-tête de
    la seconde : leurs portées sont bien plus éloignées que toutes les autres. La page est coupée
    au milieu de la plus grande bande de papier de cet écart, ce qui laisse l'en-tête à la partie
    qu'il annonce.
    """
    staves = find_staves(binary, scale)
    neighbours = list(itertools.pairwise(staves))
    gaps = [lower.top - upper.bottom for upper, lower in neighbours]
    if not gaps:
        return [(0, binary.shape[0])]
    threshold = max(
        config.section_min_gap_interlines * scale.interline_px,
        config.section_gap_ratio * float(np.median(gaps)),
    )
    cuts = [
        _paper_middle(binary, upper.bottom, lower.top)
        for (upper, lower), gap in zip(neighbours, gaps, strict=True)
        if gap > threshold
    ]
    return list(itertools.pairwise([0, *cuts, binary.shape[0]]))


def find_staves(binary: GrayImage, scale: StaffScale) -> list[Staff]:
    """Portées de la page, de haut en bas : cinq lignes fines, longues et régulièrement espacées.

    Une portée trop courte ou déformée (photo prise de biais) n'est pas vue : la page n'est
    alors simplement pas coupée.
    """
    covered = (binary == 0).mean(axis=1) >= _MIN_LINE_WIDTH
    starts, ends = _runs(covered)
    thin = ends - starts <= 2 * scale.line_thickness_px + 1
    lines = ((starts[thin] + ends[thin] - 1) / 2).tolist()
    staves: list[Staff] = []
    group: list[float] = []
    for line in lines:
        spacing = line - group[-1] if group else scale.interline_px
        if abs(spacing - scale.interline_px) > _LINE_SPACING_TOLERANCE * scale.interline_px:
            staves.extend(_staff(group))
            group = []
        group.append(line)
    staves.extend(_staff(group))
    return staves


def _staff(lines: Sequence[float]) -> list[Staff]:
    return [Staff(lines[0], lines[-1])] if len(lines) == _STAFF_LINES else []


def _paper_middle(binary: GrayImage, top: float, bottom: float) -> int:
    """Milieu de la plus grande bande de papier entre deux rangées."""
    first, last = math.ceil(top) + 1, math.floor(bottom)
    ink = (binary[first:last] == 0).sum(axis=1)
    starts, ends = _runs(ink <= _MAX_BLANK_ROW_INK * binary.shape[1])
    if starts.size == 0:
        return (first + last) // 2
    widest = int(np.argmax(ends - starts))
    return first + int(starts[widest] + ends[widest]) // 2


def _runs(mask: NDArray[np.bool_]) -> tuple[NDArray[np.intp], NDArray[np.intp]]:
    """Débuts et fins (exclues) des plages de valeurs vraies."""
    edges = np.flatnonzero(np.diff(np.concatenate(([0], mask.astype(np.int8), [0]))))
    return edges[::2], edges[1::2]


def normalize_illumination(gray: GrayImage) -> GrayImage:
    """Divise l'image par son fond estimé : les ombres et dégradés disparaissent."""
    height, width = gray.shape
    reduction = 4
    small = cv2.resize(
        gray,
        (max(1, width // reduction), max(1, height // reduction)),
        interpolation=cv2.INTER_AREA,
    )
    size = max(5, round(min(height, width) / 40 / reduction)) | 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
    background = cv2.medianBlur(cv2.morphologyEx(small, cv2.MORPH_CLOSE, kernel), 5)
    background = cv2.resize(background, (width, height), interpolation=cv2.INTER_LINEAR)
    ratio = gray.astype(np.float32) / np.maximum(background.astype(np.float32), 1.0)
    return np.clip(ratio * 255.0, 0, 255).astype(np.uint8)


def binarize(gray: GrayImage) -> GrayImage:
    """Seuil d'Otsu, plafonné pour qu'un papier uni et bruité reste blanc."""
    otsu, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    _, binary = cv2.threshold(gray, min(otsu, _MAX_THRESHOLD), 255, cv2.THRESH_BINARY)
    return binary.astype(np.uint8)


def estimate_skew(binary: GrayImage) -> float:
    """Angle des lignes de portée en degrés (sens trigonométrique de l'image).

    L'angle retenu est celui qui rend le profil de projection horizontal le plus « piqué » :
    les lignes de portée alignées concentrent l'encre sur peu de rangées.
    """
    ink = (binary == 0).astype(np.float32)
    coarse = _best_angle(_shrink(ink, 1000), np.arange(-_MAX_SKEW_DEG, _MAX_SKEW_DEG + 0.01, 0.5))
    fine = _best_angle(_shrink(ink, 2000), np.arange(coarse - 0.6, coarse + 0.61, 0.05))
    return round(fine, 2)


def estimate_staff_scale(binary: GrayImage) -> StaffScale:
    """Mesure l'interligne par les plages verticales noir/blanc (méthode classique en OMR).

    Lève `PreprocessError` si l'image ne contient pas de suite de cinq lignes fines
    régulièrement espacées sur une part suffisante de sa largeur.
    """
    ink = binary == 0
    step = max(1, ink.shape[1] // 1000)
    columns = ink[:, ::step]
    padded = np.pad(columns, ((1, 1), (0, 0))).T.astype(np.int8)
    transitions = np.diff(padded, axis=1)
    start_col, start_y = np.nonzero(transitions == 1)
    _, end_y = np.nonzero(transitions == -1)
    black = end_y - start_y
    if black.size < 2:
        raise PreprocessError("Aucune portée détectée.")

    thickness_mode = int(np.argmax(np.bincount(black)))
    thin = black <= 2 * thickness_mode + 1
    same_column = start_col[1:] == start_col[:-1]
    pairs = same_column & thin[:-1] & thin[1:]
    distances = start_y[1:] - start_y[:-1]
    candidates = distances[pairs]
    if candidates.size == 0:
        raise PreprocessError("Aucune portée détectée.")

    histogram = np.bincount(candidates)
    mode = int(np.argmax(histogram))
    tolerance = max(1.0, 0.1 * mode)
    regular = pairs & (np.abs(distances - mode) <= tolerance)
    windows = np.convolve(regular.astype(np.int32), np.ones(_STAFF_GAPS, dtype=np.int32), "valid")
    crossings = int(np.count_nonzero(windows == _STAFF_GAPS))
    if crossings < _MIN_STAFF_CROSSINGS_PER_COLUMN * columns.shape[1]:
        raise PreprocessError("Aucune portée détectée.")

    interline = _refined_mode(histogram, mode)
    thickness = _refined_mode(np.bincount(black[thin]), thickness_mode)
    return StaffScale(interline_px=interline, line_thickness_px=thickness)


def _refined_mode(histogram: NDArray[np.intp], mode: int) -> float:
    low = max(mode - 1, 0)
    values = np.arange(low, min(mode + 2, histogram.size))
    weights = histogram[low : low + values.size].astype(np.float64)
    return float(np.average(values, weights=weights))


def _best_angle(ink: NDArray[np.float32], angles: NDArray[np.float64]) -> float:
    scores = [float(np.square(_rotate(ink, -angle).sum(axis=1)).sum()) for angle in angles]
    return float(angles[int(np.argmax(scores))])


def _shrink(image: NDArray[np.float32], max_size: int) -> NDArray[np.float32]:
    factor = max_size / max(image.shape)
    if factor >= 1:
        return image
    resized = cv2.resize(image, None, fx=factor, fy=factor, interpolation=cv2.INTER_AREA)
    return np.asarray(resized, dtype=np.float32)


def _rotate(image: NDArray[np.float32], angle_deg: float) -> NDArray[np.float32]:
    height, width = image.shape
    matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle_deg, 1.0)
    rotated = cv2.warpAffine(image, matrix, (width, height), flags=cv2.INTER_LINEAR)
    return np.asarray(rotated, dtype=np.float32)


def _rotate_expanded(gray: GrayImage, angle_deg: float) -> GrayImage:
    """Rotation sans rogner : la toile est agrandie et complétée en blanc."""
    height, width = gray.shape
    radians = math.radians(angle_deg)
    cos, sin = abs(math.cos(radians)), abs(math.sin(radians))
    new_width = math.ceil(width * cos + height * sin)
    new_height = math.ceil(width * sin + height * cos)
    matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle_deg, 1.0)
    matrix[0, 2] += (new_width - width) / 2
    matrix[1, 2] += (new_height - height) / 2
    rotated = cv2.warpAffine(
        gray, matrix, (new_width, new_height), flags=cv2.INTER_LINEAR, borderValue=(255,)
    )
    return rotated.astype(np.uint8)
