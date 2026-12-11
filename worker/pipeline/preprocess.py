"""Étape `preprocess` : nettoie chaque page avant la reconnaissance musicale.

Correction de l'éclairage (ombres des photos), binarisation, redressement des portées,
mesure de l'interligne et mise à l'échelle attendue par Audiveris.
"""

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
_MIN_STAFF_CROSSINGS_PER_COLUMN = 0.3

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
class PreprocessedPage:
    index: int
    pixels: GrayImage
    """Image binaire (0 = encre, 255 = papier), redressée et mise à l'échelle."""
    skew_deg: float
    """Inclinaison mesurée sur la page d'origine (sens trigonométrique)."""
    scale: StaffScale
    """Interligne mesuré sur l'image produite."""
    resize_factor: float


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
            processed.append(_preprocess_page(page, config))
        except PreprocessError:
            skipped.append(page.index)
    if not processed:
        raise PreprocessError(
            "Aucune portée n'a été détectée : vérifiez que la photo est nette, "
            "bien éclairée et prise de face."
        )
    return PreprocessResult(pages=tuple(processed), skipped=tuple(skipped))


def _preprocess_page(page: PageImage, config: PipelineConfig) -> PreprocessedPage:
    gray = normalize_illumination(page.pixels)
    binary = binarize(gray)
    if float((binary == 0).mean()) < _MIN_INK_RATIO:
        raise PreprocessError("Page blanche.")
    skew = estimate_skew(binary)
    if abs(skew) >= 0.05:
        gray = _rotate_expanded(gray, -skew)
        binary = binarize(gray)
    scale = estimate_staff_scale(binary)
    factor = 1.0
    if not config.omr_min_interline_px <= scale.interline_px <= config.omr_max_interline_px:
        factor = config.omr_target_interline_px / scale.interline_px
        interpolation = cv2.INTER_CUBIC if factor > 1 else cv2.INTER_AREA
        resized = cv2.resize(gray, None, fx=factor, fy=factor, interpolation=interpolation)
        gray = np.asarray(resized, dtype=np.uint8)
        binary = binarize(gray)
        scale = estimate_staff_scale(binary)
    return PreprocessedPage(
        index=page.index, pixels=binary, skew_deg=skew, scale=scale, resize_factor=factor
    )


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
