"""Étape `omr` : reconnaissance musicale par Audiveris (images → MusicXML).

Audiveris est lancé en ligne de commande par un exécuteur injectable, ce qui permet de le
simuler dans les tests unitaires.
"""

import re
import subprocess
import zipfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol
from xml.etree import ElementTree

from PIL import Image

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.errors import OmrError
from pipeline.preprocess import PreprocessedPage

_MUSICXML_SUFFIXES = {".mxl", ".xml", ".musicxml"}
_MOVEMENT = re.compile(r"\.mvt(\d+)$")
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
class OmrResult:
    movements: tuple[str, ...]
    """Documents MusicXML reconnus, dans l'ordre des mouvements."""
    log: str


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
    return OmrResult(movements=tuple(_read_musicxml(path) for path in files), log=log)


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
        if path.suffix.lower() != ".mxl":
            return path.read_text(encoding="utf-8")
        with zipfile.ZipFile(path) as archive:
            return archive.read(_root_file(archive)).decode("utf-8")
    except (zipfile.BadZipFile, KeyError, UnicodeDecodeError, ElementTree.ParseError) as error:
        raise OmrError("Le résultat de la reconnaissance est illisible.") from error


def _root_file(archive: zipfile.ZipFile) -> str:
    names = archive.namelist()
    if "META-INF/container.xml" in names:
        container = ElementTree.fromstring(archive.read("META-INF/container.xml"))
        rootfile = container.find(".//rootfile")
        if rootfile is not None and rootfile.get("full-path"):
            return str(rootfile.get("full-path"))
    candidates = [name for name in names if name.endswith(".xml") and "META-INF" not in name]
    if not candidates:
        raise KeyError("aucun document MusicXML dans l'archive")
    return candidates[0]


def _tail(text: str) -> str:
    return text[-_LOG_TAIL:]
