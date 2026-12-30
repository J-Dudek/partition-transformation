"""Étape `omr` : reconnaissance musicale par Audiveris (images → MusicXML).

Audiveris est lancé en ligne de commande par un exécuteur injectable, ce qui permet de le
simuler dans les tests unitaires. Son projet (`.omr`) donne en plus la place des mesures sur
chaque image, pour les montrer sur l'original.
"""

import io
import re
import subprocess
import zipfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol
from xml.etree import ElementTree

from PIL import Image

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.errors import OmrError
from pipeline.musicxml import MusicXmlReadError, decode_musicxml
from pipeline.preprocess import PreprocessedPage

_MUSICXML_SUFFIXES = {".mxl", ".xml", ".musicxml"}
_MOVEMENT = re.compile(r"\.mvt(\d+)$")
_SHEET_FILE = re.compile(r"sheet#(\d+)/sheet#\1\.xml")
_LOG_TAIL = 4000


@dataclass(frozen=True)
class CommandResult:
    returncode: int
    stdout: str
    stderr: str


class CommandTimeoutError(Exception):
    """La commande a dépassé le délai imparti."""


class CommandRunner(Protocol):
    def __call__(self, args: Sequence[str], *, timeout_s: float) -> CommandResult: ...


def run_command(args: Sequence[str], *, timeout_s: float) -> CommandResult:
    """Exécuteur réel : lance un sous-processus sans shell et capture ses sorties."""
    try:
        completed = subprocess.run(
            list(args), capture_output=True, text=True, timeout=timeout_s, check=False
        )
    except subprocess.TimeoutExpired as error:
        raise CommandTimeoutError(timeout_s) from error
    return CommandResult(completed.returncode, completed.stdout, completed.stderr)


@dataclass(frozen=True)
class StaffBand:
    """Portée d'une partie d'un système : hauteur de sa première et de sa dernière ligne (px)."""

    part: int
    """Rang de la partie dans le système, à partir de 1."""
    top: float
    bottom: float


@dataclass(frozen=True)
class SystemLayout:
    measures: tuple[tuple[float, float], ...]
    """Bords gauche et droit de chaque mesure, dans l'ordre (px)."""
    staves: tuple[StaffBand, ...]


@dataclass(frozen=True)
class SheetLayout:
    """Place des mesures sur une image envoyée à Audiveris, en pixels de cette image."""

    width: int
    height: int
    interline: float
    systems: tuple[SystemLayout, ...]


@dataclass(frozen=True)
class OmrResult:
    movements: tuple[str, ...]
    """Documents MusicXML reconnus, dans l'ordre des mouvements."""
    log: str
    layouts: Mapping[int, SheetLayout] = field(default_factory=dict[int, SheetLayout])
    """Place des mesures de chaque image, par rang à partir de 0 ; une image écartée par
    Audiveris, ou un projet illisible, n'en a pas."""


def recognize(
    pages: Sequence[PreprocessedPage],
    *,
    workdir: Path,
    runner: CommandRunner = run_command,
    config: PipelineConfig = DEFAULT_CONFIG,
) -> OmrResult:
    if not pages:
        raise OmrError("Aucune page à reconnaître.")
    source = workdir / "input.tif"
    output = workdir / "audiveris"
    output.mkdir(parents=True, exist_ok=True)
    _write_tiff(pages, source)

    # Les pages sont lues une à une : la lecture en parallèle d'Audiveris 5.11
    # (`-constant org.audiveris.omr.sheet.Book.processAllStubsInParallel=true`, −21 % sur deux
    # cœurs) échoue par moments sur une erreur de concurrence (NullPointerException).
    args = [
        *config.audiveris_command,
        "-batch",
        "-export",
        "-output",
        str(output),
        "--",
        str(source),
    ]
    try:
        result = runner(args, timeout_s=config.omr_timeout_s)
    except CommandTimeoutError as error:
        raise OmrError(
            "La reconnaissance a pris trop de temps : essayez avec moins de pages à la fois."
        ) from error
    except OSError as error:
        raise OmrError(
            "Le moteur de reconnaissance (Audiveris) est indisponible.", details=str(error)
        ) from error

    log = _tail(result.stdout + result.stderr)
    if result.returncode != 0:
        raise OmrError(
            f"La reconnaissance musicale a échoué (code {result.returncode}).", details=log
        )
    files = sorted(
        (path for path in output.rglob("*") if path.suffix.lower() in _MUSICXML_SUFFIXES),
        key=_movement_order,
    )
    if not files:
        raise OmrError(
            "Aucune musique n'a été reconnue : vérifiez la netteté et le cadrage des pages.",
            details=log,
        )
    project = next(output.rglob("*.omr"), None)
    return OmrResult(
        movements=tuple(_read_musicxml(path) for path in files),
        log=log,
        layouts=read_layouts(project.read_bytes()) if project else {},
    )


def read_layouts(project: bytes) -> dict[int, SheetLayout]:
    """Place des mesures de chaque image d'un projet Audiveris (`sheet#N` : image de rang N-1).
    Une page illisible est ignorée : elle ne fera que manquer à l'original."""
    try:
        with zipfile.ZipFile(io.BytesIO(project)) as archive:
            sheets = {
                int(match.group(1)) - 1: archive.read(name)
                for name in archive.namelist()
                if (match := _SHEET_FILE.fullmatch(name))
            }
    except zipfile.BadZipFile:
        return {}
    layouts: dict[int, SheetLayout] = {}
    for index, data in sheets.items():
        try:
            layouts[index] = _sheet_layout(ElementTree.fromstring(data))
        except (ElementTree.ParseError, ValueError):
            continue
    return layouts


def _sheet_layout(sheet: ElementTree.Element) -> SheetLayout:
    picture = sheet.find("picture")
    return SheetLayout(
        width=int(_number(picture, "width")),
        height=int(_number(picture, "height")),
        interline=_number(sheet.find("scale/interline"), "main"),
        systems=tuple(_system_layout(system) for system in sheet.iterfind("page/system")),
    )


def _system_layout(system: ElementTree.Element) -> SystemLayout:
    staves = tuple(
        _staff_band(int(_number(part, "id")), staff)
        for part in system.iterfind("part")
        for staff in part.iterfind("staff")
    )
    if not staves:
        raise ValueError("système sans portée")
    return SystemLayout(
        measures=tuple(
            (_number(stack, "left"), _number(stack, "right")) for stack in system.iterfind("stack")
        ),
        staves=staves,
    )


def _staff_band(part: int, staff: ElementTree.Element) -> StaffBand:
    heights = [_number(point, "y") for point in staff.iterfind("lines/line/point")]
    if not heights:
        raise ValueError("portée sans lignes")
    return StaffBand(part, min(heights), max(heights))


def _number(element: ElementTree.Element | None, name: str) -> float:
    value = element.get(name) if element is not None else None
    if value is None:
        raise ValueError(f"attribut {name} absent")
    return float(value)


def _write_tiff(pages: Sequence[PreprocessedPage], path: Path) -> None:
    images = [Image.fromarray(page.pixels) for page in pages]
    images[0].save(
        path, format="TIFF", compression="tiff_lzw", save_all=True, append_images=images[1:]
    )


def _movement_order(path: Path) -> tuple[int, str]:
    match = _MOVEMENT.search(path.name.removesuffix(path.suffix))
    return (int(match.group(1)) if match else 0, path.name)


def _read_musicxml(path: Path) -> str:
    try:
        return decode_musicxml(path.read_bytes())
    except MusicXmlReadError as error:
        raise OmrError("Le résultat de la reconnaissance est illisible.") from error


def _tail(text: str) -> str:
    return text[-_LOG_TAIL:]
