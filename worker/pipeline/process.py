"""Enchaînement des étapes : d'un fichier déposé à une partie A5 prête à imprimer, gravée en
vertical et en horizontal."""

import dataclasses
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from pipeline.config import DEFAULT_CONFIG, Orientation, PipelineConfig
from pipeline.errors import MetadataError, TransposeError
from pipeline.ingest import ingest
from pipeline.instruments import get_instrument
from pipeline.layout import LayoutSettings, layout
from pipeline.metadata import (
    MetadataOverrides,
    ScoreMetadata,
    drop_title_echo,
    extract_metadata,
)
from pipeline.omr import CommandRunner, recognize, run_command
from pipeline.preprocess import preprocess
from pipeline.render_pdf import PageHeader, render_pdf
from pipeline.transpose import transpose
from pipeline.validate import Issue, validate


@dataclass(frozen=True)
class ProcessRequest:
    data: bytes
    filename: str | None = None
    overrides: MetadataOverrides = dataclasses.field(default_factory=MetadataOverrides)
    target: str | None = None
    """Clé de l'instrument pour lequel réécrire la partie, si différent de l'original."""
    octave_shift: int = 0


@dataclass(frozen=True)
class Engraving:
    """Partie gravée dans un sens de page : le PDF à imprimer."""

    orientation: Orientation
    pdf: bytes
    page_count: int
    staff_height_mm: float
    layout: LayoutSettings = dataclasses.field(default_factory=LayoutSettings)
    """Réglages demandés (automatiques pour un premier traitement)."""


@dataclass(frozen=True)
class ProcessResult:
    engravings: tuple[Engraving, ...]
    """Une gravure par sens de page, dans l'ordre de `Orientation`."""
    musicxml: str
    """Partie finale (transposée le cas échéant), pour l'aperçu Verovio de l'interface."""
    metadata: ScoreMetadata
    issues: tuple[Issue, ...]
    needs_review: bool
    transposition: str | None
    skipped_pages: tuple[int, ...]

    def engraving(self, orientation: Orientation) -> Engraving:
        return next(
            engraving for engraving in self.engravings if engraving.orientation is orientation
        )


def process(
    request: ProcessRequest,
    *,
    workdir: Path,
    runner: CommandRunner = run_command,
    config: PipelineConfig = DEFAULT_CONFIG,
) -> ProcessResult:
    source = ingest(request.data, config=config)
    prepared = preprocess(source.pages, config=config)
    recognized = recognize(prepared.pages, workdir=workdir, runner=runner, config=config)
    report = validate(recognized.movements, config=config)
    metadata = extract_metadata(
        report.musicxml,
        overrides=request.overrides,
        document_title=source.title,
        filename=request.filename,
    )

    musicxml = drop_title_echo(report.musicxml, metadata.title)
    transposition: str | None = None
    if request.target is not None:
        if metadata.instrument is None:
            raise TransposeError(
                "Impossible de transposer : l'instrument d'origine n'a pas été reconnu, "
                "précisez-le lors du dépôt."
            )
        try:
            target = get_instrument(request.target)
        except KeyError as error:
            raise MetadataError(f"Instrument inconnu : « {request.target} ».") from error
        transposed = transpose(
            musicxml,
            source=metadata.instrument,
            target=target,
            octave_shift=request.octave_shift,
        )
        musicxml, transposition = transposed.musicxml, transposed.interval
        metadata = dataclasses.replace(metadata, instrument=target)

    return ProcessResult(
        engravings=engrave(musicxml, PageHeader.from_metadata(metadata), config=config),
        musicxml=musicxml,
        metadata=metadata,
        issues=report.issues,
        needs_review=report.needs_review,
        transposition=transposition,
        skipped_pages=prepared.skipped,
    )


def engrave(
    musicxml: str,
    header: PageHeader,
    *,
    layouts: Mapping[Orientation, LayoutSettings] | None = None,
    config: PipelineConfig = DEFAULT_CONFIG,
) -> tuple[Engraving, ...]:
    """Grave la partie dans chaque sens de page, avec les réglages demandés pour chacun
    (automatiques à défaut) : au premier traitement comme à chaque regravure."""
    return tuple(
        _engrave(musicxml, header, orientation, (layouts or {}).get(orientation), config)
        for orientation in Orientation
    )


def _engrave(
    musicxml: str,
    header: PageHeader,
    orientation: Orientation,
    settings: LayoutSettings | None,
    config: PipelineConfig,
) -> Engraving:
    settings = settings or LayoutSettings()
    oriented = config.oriented(orientation)
    engraved = layout(musicxml, config=oriented, settings=settings)
    rendered = render_pdf(engraved, header, config=oriented)
    return Engraving(
        orientation, rendered.data, rendered.page_count, engraved.staff_height_mm, settings
    )
