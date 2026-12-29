"""Étape `layout` : gravure de la partie au format de page, en occupant au maximum la page.

La taille de la musique est réglée par l'option `unit` de Verovio (demi-interligne, en
dixièmes de millimètre quand la page est exprimée en dixièmes de millimètre). Sauf taille
choisie par le musicien, on cherche la plus grande qui n'ajoute pas de page par rapport à la
taille minimale lisible. « Tout sur une seule page » cherche en plus l'espacement des notes et
des lignes qui donne la musique la plus grande sur une page.

L'interface prévisualise la gravure avec le même Verovio (WASM) : elle reçoit les options de
`verovio_options` par `contracts/engraving.json` et reproduit `engraving_source` et
`_fit_single_page` (web/src/app/core/engraving.ts). Toute évolution de l'un se reporte sur l'autre.
"""

import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol, Self
from xml.etree import ElementTree

import verovio

from pipeline.config import DEFAULT_CONFIG, DEFAULT_SPACING, PipelineConfig
from pipeline.errors import LayoutError

STAFF_MM_PER_UNIT = 0.8
"""Hauteur de portée (4 interlignes) en mm pour une `unit` Verovio de 1."""

_MIN_UNIT = 4.5  # bornes acceptées par Verovio
_MAX_UNIT = 12.0
_SVG = "{http://www.w3.org/2000/svg}"
_TRANSLATE = re.compile(r"translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)")
_HORIZONTAL_LINE = re.compile(r"M\s*([-\d.]+)[\s,]+([-\d.]+)\s*L\s*([-\d.]+)[\s,]+([-\d.]+)")

type VerovioOptions = Mapping[str, int | float | str | bool]


@dataclass(frozen=True)
class LayoutSettings:
    """Mise en page choisie par le musicien ; `None` laisse le réglage automatique."""

    staff_height_mm: float | None = None
    """Hauteur de portée imposée, sinon la plus grande qui n'ajoute pas de page."""
    system_spacing: int | None = None
    """Espace minimal entre deux lignes, en demi-interlignes."""
    measures_per_system: int | None = None
    """Nombre de mesures par ligne, sinon autant que la ligne en contient."""
    single_page: bool = False
    """Tout sur une seule page : taille, espacements et coupures sont calculés ensemble, les
    autres réglages sont ignorés."""


@dataclass(frozen=True)
class PageGeometry:
    """Page et marges en dixièmes de millimètre, l'unité de Verovio."""

    width: int
    height: int
    margin_top: int
    margin_bottom: int
    margin_left: int
    margin_right: int

    @classmethod
    def from_config(cls, config: PipelineConfig) -> Self:
        def tenths(mm: float) -> int:
            return round(mm * 10)

        return cls(
            width=tenths(config.page.width_mm),
            height=tenths(config.page.height_mm),
            margin_top=tenths(config.music_top_mm),
            margin_bottom=tenths(config.margins.bottom_mm),
            margin_left=tenths(config.margins.left_mm),
            margin_right=tenths(config.margins.right_mm),
        )


def verovio_options(
    page: PageGeometry,
    *,
    config: PipelineConfig = DEFAULT_CONFIG,
    settings: LayoutSettings = LayoutSettings(),
) -> dict[str, int | float | str | bool]:
    """Options de Verovio pour cette page, hors taille (`unit`, réglée à chaque essai)."""
    spacing = settings.system_spacing
    return {
        "pageWidth": page.width,
        "pageHeight": page.height,
        "pageMarginTop": page.margin_top,
        "pageMarginBottom": page.margin_bottom,
        "pageMarginLeft": page.margin_left,
        "pageMarginRight": page.margin_right,
        "scale": 100,
        "header": "none",
        "footer": "none",
        "breaks": "auto" if settings.measures_per_system is None else "line",
        **DEFAULT_SPACING.verovio_options(),
        "spacingSystem": config.default_system_spacing if spacing is None else spacing,
        "adjustPageHeight": False,
        "justifyVertically": True,
        "xmlIdSeed": 1,
    }


def engraving_source(musicxml: str, *, measures_per_system: int | None) -> str:
    """Partie telle que Verovio la grave : noms de partie masqués (l'instrument figure dans
    l'en-tête), sauts de ligne et de page d'origine retirés, puis, si demandé, une nouvelle
    ligne toutes les `measures_per_system` mesures."""
    try:
        root = ElementTree.fromstring(musicxml)
    except ElementTree.ParseError as error:
        raise LayoutError("La partition à graver est illisible.") from error
    for score_part in root.iterfind("part-list/score-part"):
        for name in score_part.iterfind("part-name"):
            name.set("print-object", "no")
        for tag in ("part-abbreviation", "part-name-display", "part-abbreviation-display"):
            for element in score_part.findall(tag):
                score_part.remove(element)
    for part in root.iterfind("part"):
        for index, measure in enumerate(part.iterfind("measure")):
            for layout_hint in measure.iterfind("print"):
                layout_hint.attrib.pop("new-system", None)
                layout_hint.attrib.pop("new-page", None)
            if measures_per_system and index and index % measures_per_system == 0:
                layout_hint = measure.find("print")
                if layout_hint is None:
                    layout_hint = ElementTree.Element("print")
                    measure.insert(0, layout_hint)
                layout_hint.set("new-system", "yes")
    return ElementTree.tostring(root, encoding="unicode")


class Engraver(Protocol):
    def load(self, musicxml: str, options: VerovioOptions) -> None: ...
    def page_count(self, unit: float) -> int: ...
    def render(self, unit: float) -> tuple[str, ...]: ...


@dataclass(frozen=True)
class LayoutResult:
    pages: tuple[str, ...]
    """Une page SVG par page imprimée."""
    unit: float
    staff_height_mm: float

    @property
    def page_count(self) -> int:
        return len(self.pages)


def layout(
    musicxml: str,
    *,
    config: PipelineConfig = DEFAULT_CONFIG,
    engraver: Engraver | None = None,
    settings: LayoutSettings = LayoutSettings(),
) -> LayoutResult:
    _check(settings, config)
    engraver = engraver or VerovioEngraver()
    unit = _fit_single_page(musicxml, engraver, config) if settings.single_page else None
    if unit is None:
        if settings.single_page:  # trop longue pour une page : gravure automatique
            settings = LayoutSettings()
        unit = _fit_settings(musicxml, engraver, config, settings)
    pages = engraver.render(unit)
    if not pages:
        raise LayoutError("La gravure n'a produit aucune page.")
    return LayoutResult(pages=pages, unit=unit, staff_height_mm=unit * STAFF_MM_PER_UNIT)


def _fit_settings(
    musicxml: str, engraver: Engraver, config: PipelineConfig, settings: LayoutSettings
) -> float:
    """Charge la partie avec ces réglages et donne sa taille : imposée, sinon la plus grande."""
    engraver.load(
        engraving_source(musicxml, measures_per_system=settings.measures_per_system),
        verovio_options(PageGeometry.from_config(config), config=config, settings=settings),
    )
    if settings.staff_height_mm is not None:
        return settings.staff_height_mm / STAFF_MM_PER_UNIT
    low = _clamp(config.min_staff_height_mm / STAFF_MM_PER_UNIT)
    return _largest_unit(engraver, config, low=low, pages=engraver.page_count(low))


def _fit_single_page(musicxml: str, engraver: Engraver, config: PipelineConfig) -> float | None:
    """Charge la partie avec l'espacement qui la rend la plus lisible sur une seule page et donne
    sa taille ; rien si elle n'y tient pas.

    L'espacement le plus serré donne la plus grande taille possible. On retient ensuite le plus
    aéré qui la garde, à `single_page_size_tolerance` près : les notes ne sont serrées que si la
    musique y gagne vraiment en taille."""
    source = engraving_source(musicxml, measures_per_system=None)
    options = verovio_options(PageGeometry.from_config(config), config=config)
    *looser, tightest = (spacing.verovio_options() for spacing in config.single_page_spacings)

    engraver.load(source, {**options, **tightest})
    low = _clamp(config.single_page_min_staff_height_mm / STAFF_MM_PER_UNIT)
    if engraver.page_count(low) > 1:
        return None
    best = _largest_unit(engraver, config, low=low, pages=1)
    wanted = max(low, best * (1 - config.single_page_size_tolerance))
    for spacing in looser:
        engraver.load(source, {**options, **spacing})
        if engraver.page_count(wanted) <= 1:
            return _largest_unit(engraver, config, low=wanted, pages=1)
    engraver.load(source, {**options, **tightest})
    return best


def _check(settings: LayoutSettings, config: PipelineConfig) -> None:
    """Refuse un réglage hors des bornes proposées par l'interface."""
    height = settings.staff_height_mm
    low, high = config.manual_min_staff_height_mm, config.manual_max_staff_height_mm
    if height is not None and not low <= height <= high:
        raise LayoutError(f"La hauteur de portée doit être comprise entre {low:g} et {high:g} mm.")
    spacing = settings.system_spacing
    if spacing is not None and not 0 <= spacing <= config.max_system_spacing:
        raise LayoutError(
            "L'espacement entre les lignes doit être compris entre 0 et "
            f"{config.max_system_spacing}."
        )
    measures = settings.measures_per_system
    if measures is not None and not 1 <= measures <= config.max_measures_per_system:
        raise LayoutError(
            f"Le nombre de mesures par ligne doit être compris entre 1 et "
            f"{config.max_measures_per_system}."
        )


def _largest_unit(engraver: Engraver, config: PipelineConfig, *, low: float, pages: int) -> float:
    """Plus grande taille qui tient sur `pages` pages, sachant que `low` y tient."""
    high = _clamp(config.max_staff_height_mm / STAFF_MM_PER_UNIT)
    precision = config.layout_precision_mm / STAFF_MM_PER_UNIT

    if engraver.page_count(high) <= pages:
        return high
    while high - low > precision:
        middle = (low + high) / 2
        if engraver.page_count(middle) <= pages:
            low = middle
        else:
            high = middle
    return low


def _clamp(unit: float) -> float:
    return min(max(unit, _MIN_UNIT), _MAX_UNIT)


class VerovioEngraver:
    """Graveur Verovio : la partition est chargée une fois, puis remise en page à la demande.
    Chaque chargement part d'une boîte à outils neuve : ni options ni identifiants ne restent."""

    def __init__(self) -> None:
        verovio.enableLog(verovio.LOG_OFF)
        self._toolkit = verovio.toolkit()
        self._unit: float | None = None

    def load(self, musicxml: str, options: VerovioOptions) -> None:
        self._toolkit = verovio.toolkit()
        self._toolkit.setOptions(dict(options))  # pyright: ignore[reportUnknownMemberType]
        if not self._toolkit.loadData(musicxml):
            raise LayoutError("La partition à graver est illisible.")
        self._unit = None

    def page_count(self, unit: float) -> int:
        self._apply(unit)
        return self._toolkit.getPageCount()

    def render(self, unit: float) -> tuple[str, ...]:
        self._apply(unit)
        count = self._toolkit.getPageCount()
        return tuple(self._toolkit.renderToSVG(number) for number in range(1, count + 1))

    def _apply(self, unit: float) -> None:
        if unit != self._unit:
            self._toolkit.setOptions({"unit": unit})  # pyright: ignore[reportUnknownMemberType]
            self._toolkit.redoLayout()  # pyright: ignore[reportUnknownMemberType]
            self._unit = unit


def staff_lines_mm(svg: str, page_width_mm: float) -> list[tuple[float, float]]:
    """Position verticale (mm, depuis le haut de la page) de la première et de la dernière
    ligne de chaque portée d'une page SVG produite par Verovio."""
    root = ElementTree.fromstring(svg)
    scale = root.find(f".//{_SVG}svg[@class='definition-scale']")
    if scale is None:
        return []
    view_width = float(scale.get("viewBox", "0 0 1 1").split()[2])
    to_mm = page_width_mm / view_width
    staves: list[tuple[float, float]] = []
    _collect_staves(scale, 0.0, to_mm, staves)
    return staves


def _collect_staves(
    element: ElementTree.Element, offset_y: float, to_mm: float, staves: list[tuple[float, float]]
) -> None:
    for child in element:
        child_offset = offset_y
        translate = _TRANSLATE.search(child.get("transform", ""))
        if translate:
            child_offset += float(translate.group(2))
        if child.tag == f"{_SVG}g" and "staff" in child.get("class", "").split():
            ys = [
                float(match.group(2))
                for path in child.findall(f"{_SVG}path")
                if (match := _HORIZONTAL_LINE.match(path.get("d", "")))
                and match.group(2) == match.group(4)
            ]
            if len(ys) >= 2:
                staves.append(((min(ys) + child_offset) * to_mm, (max(ys) + child_offset) * to_mm))
        _collect_staves(child, child_offset, to_mm, staves)
