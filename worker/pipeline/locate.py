"""Mesures cadrées sur l'original : où se trouve, sur les pages déposées, chaque mesure de la
partie, pour montrer d'un geste celle qu'une anomalie signale.

Audiveris donne la place de chaque mesure sur chaque image (`omr.SheetLayout`). Les mesures d'un
exemplaire s'y retrouvent dans l'ordre : pages, systèmes puis mesures. Faute de correspondance
certaine (autant de mesures de part et d'autre), rien n'est cadré plutôt que de cadrer faux.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from xml.etree import ElementTree

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.omr import SheetLayout, StaffBand, SystemLayout
from pipeline.split import Excerpt


@dataclass(frozen=True)
class MeasureBox:
    """Cadre d'une mesure sur l'original, en fractions de la largeur et de la hauteur de sa
    page."""

    measure: int
    """Numéro de la mesure dans la partie, celui des anomalies."""
    page: int
    """Page de l'original de la partie, à partir de 1."""
    x: float
    y: float
    width: float
    height: float


@dataclass(frozen=True)
class _Column:
    page: int
    sheet: SheetLayout
    system: SystemLayout
    left: float
    right: float


def locate_measures(
    excerpt: Excerpt,
    musicxml: str,
    layouts: Mapping[int, SheetLayout],
    *,
    config: PipelineConfig = DEFAULT_CONFIG,
) -> tuple[MeasureBox, ...]:
    """Cadre des mesures de `musicxml`, la partie contrôlée tirée de `excerpt`."""
    if not excerpt.sheets or any(sheet not in layouts for sheet in excerpt.sheets):
        return ()
    columns = [
        _Column(page, layouts[sheet], system, left, right)
        for page, sheet in enumerate(excerpt.sheets, start=1)
        for system in layouts[sheet].systems
        for left, right in system.measures
    ]
    numbers = _measure_numbers(musicxml)
    recognized = sum(len(_measure_numbers(document)) for document in excerpt.movements)
    if not len(columns) == len(numbers) == recognized:
        return ()
    return tuple(
        _box(int(number), column, excerpt.part, config)
        for number, column in zip(numbers, columns, strict=True)
        if number.isdigit()
    )


def _measure_numbers(document: str) -> list[str]:
    """Numéros des mesures de la première partie, dans l'ordre."""
    part = ElementTree.fromstring(document).find("part")
    return [] if part is None else [m.get("number", "") for m in part.iterfind("measure")]


def _box(number: int, column: _Column, part: int | None, config: PipelineConfig) -> MeasureBox:
    staves = _staves(column.system, part)
    margin = config.located_measure_margin_interlines * column.sheet.interline
    width, height = column.sheet.width, column.sheet.height
    left, right = max(column.left, 0.0), min(column.right, width)
    top = max(min(staff.top for staff in staves) - margin, 0.0)
    bottom = min(max(staff.bottom for staff in staves) + margin, height)
    return MeasureBox(
        number,
        column.page,
        left / width,
        top / height,
        (right - left) / width,
        (bottom - top) / height,
    )


def _staves(system: SystemLayout, part: int | None) -> Sequence[StaffBand]:
    """Portées de l'instrument, ou du système entier s'il n'y figure pas."""
    own = [staff for staff in system.staves if staff.part == part]
    return own or system.staves
