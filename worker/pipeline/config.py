"""Paramètres métier du pipeline, centralisés ici et nulle part ailleurs."""

import dataclasses
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Self

MM_PER_INCH = 25.4
PT_PER_INCH = 72.0


def mm_to_pt(mm: float) -> float:
    return mm * PT_PER_INCH / MM_PER_INCH


class Orientation(StrEnum):
    """Sens de la page. Chaque partie est gravée dans les deux : le musicien choisit le sien."""

    PORTRAIT = "portrait"
    LANDSCAPE = "landscape"


@dataclass(frozen=True)
class PageFormat:
    name: str
    width_mm: float
    height_mm: float

    def oriented(self, orientation: Orientation) -> Self:
        """Le même format, petit côté en largeur (portrait) ou en hauteur (paysage)."""
        short, long = sorted((self.width_mm, self.height_mm))
        if orientation is Orientation.PORTRAIT:
            return dataclasses.replace(self, width_mm=short, height_mm=long)
        return dataclasses.replace(self, width_mm=long, height_mm=short)

    @property
    def width_pt(self) -> float:
        return mm_to_pt(self.width_mm)

    @property
    def height_pt(self) -> float:
        return mm_to_pt(self.height_mm)


A5 = PageFormat("A5", 148.0, 210.0)


@dataclass(frozen=True)
class Margins:
    top_mm: float
    bottom_mm: float
    left_mm: float
    right_mm: float


@dataclass(frozen=True)
class MusicSpacing:
    """Espacement de la musique, du plus aéré au plus serré selon les valeurs."""

    system: int
    """Espace minimal entre deux lignes, en demi-interlignes."""
    linear: float
    """Espace entre les notes, quelle que soit leur durée."""
    non_linear: float
    """Espace supplémentaire accordé aux notes longues."""

    def verovio_options(self) -> dict[str, int | float]:
        return {
            "spacingSystem": self.system,
            "spacingLinear": self.linear,
            "spacingNonLinear": self.non_linear,
        }


DEFAULT_SPACING = MusicSpacing(system=4, linear=0.25, non_linear=0.6)
"""Espacement ordinaire : les valeurs par défaut de Verovio."""


@dataclass(frozen=True)
class PipelineConfig:
    # Page et gravure
    page: PageFormat = A5
    margins: Margins = field(default_factory=lambda: Margins(5.0, 6.0, 6.0, 6.0))
    header_height_mm: float = 9.0  # une ligne : titre, compositeur, instrument et pupitre
    min_staff_height_mm: float = 6.0
    max_staff_height_mm: float = 9.0
    layout_precision_mm: float = 0.05

    # Réglages de mise en page laissés au musicien (« Ajuster la mise en page »)
    manual_min_staff_height_mm: float = 5.0
    manual_max_staff_height_mm: float = 9.6  # `unit` 12, le maximum de Verovio
    default_system_spacing: int = DEFAULT_SPACING.system
    max_system_spacing: int = 24
    max_measures_per_system: int = 12

    # Réglage « Tout sur une seule page »
    single_page_min_staff_height_mm: float = 3.6  # `unit` 4,5, le minimum de Verovio
    single_page_size_tolerance: float = 0.03
    """Part de la taille de la musique qu'on cède pour un espacement plus aéré."""
    single_page_spacings: tuple[MusicSpacing, ...] = (
        DEFAULT_SPACING,
        MusicSpacing(system=2, linear=0.25, non_linear=0.6),
        MusicSpacing(system=2, linear=0.2, non_linear=0.55),
        MusicSpacing(system=1, linear=0.2, non_linear=0.55),
        MusicSpacing(system=1, linear=0.15, non_linear=0.5),
        MusicSpacing(system=0, linear=0.1, non_linear=0.5),
    )
    """Espacements essayés, du plus aéré au plus serré."""

    # Entrée
    raster_dpi: int = 300
    max_pages: int = 20
    max_image_pixels: int = 80_000_000
    max_musicxml_bytes: int = 50_000_000
    """Taille d'un MusicXML compressé (.mxl) une fois décompressé : une partie en fait moins d'un
    million, une archive piégée épuiserait la mémoire du worker."""

    # Parties imprimées l'une sous l'autre sur une même page (deux A5 sur un A4) : la page est
    # coupée entre deux portées bien plus éloignées que les autres (en-tête de la partie suivante)
    section_min_gap_interlines: float = 20.0
    section_gap_ratio: float = 2.5
    """Écart minimal entre deux parties, rapporté à l'écart médian entre les portées."""

    # Reconnaissance (Audiveris)
    omr_min_interline_px: int = 16
    omr_target_interline_px: int = 22
    omr_max_interline_px: int = 40
    omr_max_pixels: int = 20_000_000
    """Au-delà, Audiveris écarte la page (« Too large image »)."""
    audiveris_command: tuple[str, ...] = ("audiveris",)
    omr_timeout_s: float = 600.0

    # Original montré à côté de la gravure (page de relecture)
    original_preview_width_px: int = 1400
    original_jpeg_quality: int = 80
    located_measure_margin_interlines: float = 2.0
    """Marge au-dessus et au-dessous des portées d'une mesure cadrée sur l'original, en
    interlignes : de quoi garder les notes sur lignes supplémentaires."""

    # Découpage d'un fichier en parties (étape `split`)
    heading_size_ratio: float = 0.8
    """Un texte de la page est un titre de partie s'il est presque aussi grand que le plus grand
    titre du fichier."""
    heading_similarity: float = 0.85
    """Deux titres lus par l'OCR sont le même au-delà de cette ressemblance (0 à 1)."""

    # Contrôle
    max_invalid_measure_ratio: float = 0.25
    min_lyrics_ratio: float = 0.2
    """Part minimale des notes d'une partie qui portent une parole pour qu'elle soit chantée : en
    dessous, ses paroles sont des textes mal lus (une nuance sous la portée…) et sont retirées."""
    max_flag_chord_ratio: float = 0.05
    """Part maximale des notes jouées en accord pour qu'une partie se joue une note à la fois :
    un accord de deux noires y est alors une croche dont le crochet a été lu comme une note."""
    flag_head_steps: tuple[int, int] = (4, 7)
    """Écart, en degrés, entre une note et son crochet lu comme une seconde note, au bout de la
    hampe : la hampe mesure 3,5 interlignes (7 degrés) et le crochet en occupe le bout."""

    # Exemplaires d'une même partie (étape `collate`)
    min_copy_agreement: float = 0.5
    """Part minimale des mesures lues sans anomalie dans deux exemplaires qui doivent y être
    identiques pour qu'on les combine mesure par mesure : en dessous, ils ne sont pas alignés."""

    def __post_init__(self) -> None:
        checks = {
            "hauteur de portée minimale positive": self.min_staff_height_mm > 0,
            "hauteur de portée minimale ≤ maximale": (
                self.min_staff_height_mm <= self.max_staff_height_mm
            ),
            "résolution d'au moins 150 dpi": self.raster_dpi >= 150,
            "au moins une page acceptée": self.max_pages >= 1,
            "taille de MusicXML positive": self.max_musicxml_bytes > 0,
            "interlignes Audiveris ordonnés": (
                0
                < self.omr_min_interline_px
                <= self.omr_target_interline_px
                <= self.omr_max_interline_px
            ),
            "taille d'image Audiveris positive": self.omr_max_pixels > 0,
            "largeur de l'aperçu de l'original positive": self.original_preview_width_px > 0,
            "qualité JPEG de l'original entre 1 et 100": 1 <= self.original_jpeg_quality <= 100,
            "écart minimal entre parties positif": self.section_min_gap_interlines > 0,
            "écart entre parties supérieur à l'écart ordinaire": self.section_gap_ratio > 1,
            "taille relative des titres entre 0 et 1": 0 < self.heading_size_ratio <= 1,
            "ressemblance des titres entre 0 et 1": 0 < self.heading_similarity <= 1,
            "part de notes chantées entre 0 et 1": 0 <= self.min_lyrics_ratio <= 1,
            "part d'accords entre 0 et 1": 0 <= self.max_flag_chord_ratio <= 1,
            "écart du crochet positif et ordonné": (
                0 < self.flag_head_steps[0] <= self.flag_head_steps[1]
            ),
            "concordance des exemplaires entre 0 et 1": 0 < self.min_copy_agreement <= 1,
            "en-tête de hauteur positive": self.header_height_mm >= 0,
            "précision de mise en page positive": self.layout_precision_mm > 0,
            "hauteurs de portée manuelles positives et ordonnées": (
                0 < self.manual_min_staff_height_mm <= self.manual_max_staff_height_mm
            ),
            "espacement par défaut entre 0 et le maximum": (
                0 <= self.default_system_spacing <= self.max_system_spacing
            ),
            "portée minimale sur une seule page positive": self.single_page_min_staff_height_mm > 0,
            "tolérance de taille entre 0 et 1": 0 <= self.single_page_size_tolerance < 1,
            "au moins un espacement pour une seule page": len(self.single_page_spacings) >= 1,
            "au moins une mesure par ligne": self.max_measures_per_system >= 1,
            "zone de musique non vide dans les deux sens": all(
                min(self._music_size_mm(self.page.oriented(orientation))) > 0
                for orientation in Orientation
            ),
        }
        failed = [name for name, ok in checks.items() if not ok]
        if failed:
            raise ValueError(f"configuration invalide : {', '.join(failed)}")

    def oriented(self, orientation: Orientation) -> Self:
        """La même configuration, page dans le sens demandé."""
        return dataclasses.replace(self, page=self.page.oriented(orientation))

    @property
    def music_width_mm(self) -> float:
        return self._music_size_mm(self.page)[0]

    @property
    def music_top_mm(self) -> float:
        return self.margins.top_mm + self.header_height_mm

    @property
    def music_height_mm(self) -> float:
        return self._music_size_mm(self.page)[1]

    def _music_size_mm(self, page: PageFormat) -> tuple[float, float]:
        """Largeur et hauteur de la zone de musique : page moins marges et en-tête."""
        width = page.width_mm - self.margins.left_mm - self.margins.right_mm
        height = page.height_mm - self.music_top_mm - self.margins.bottom_mm
        return width, height


DEFAULT_CONFIG = PipelineConfig()
