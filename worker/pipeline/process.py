"""Enchaînement des étapes : d'un fichier déposé aux parties A5 prêtes à imprimer, gravées en
vertical et en horizontal. Un fichier qui enchaîne plusieurs parties (une par instrument ou
pupitre) en donne autant."""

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
from pipeline.split import DetectedPart, split
from pipeline.transpose import transpose
from pipeline.validate import Issue, ValidationReport, validate


@dataclass(frozen=True)
class ProcessRequest:
    data: bytes
    filename: str | None = None
    overrides: MetadataOverrides = dataclasses.field(default_factory=MetadataOverrides)
    """Saisie du musicien, pour chaque partie du fichier ; le pupitre seulement s'il n'y en a
    qu'une."""
    target: str | None = None
    """Clé de l'instrument pour lequel réécrire les parties, si différent de l'original."""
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
class PartResult:
    engravings: tuple[Engraving, ...]
    """Une gravure par sens de page, dans l'ordre de `Orientation`."""
    musicxml: str
    """Partie finale (transposée le cas échéant), pour l'aperçu Verovio de l'interface."""
    metadata: ScoreMetadata
    issues: tuple[Issue, ...]
    needs_review: bool
    transposition: str | None

    def engraving(self, orientation: Orientation) -> Engraving:
        return next(
            engraving for engraving in self.engravings if engraving.orientation is orientation
        )


@dataclass(frozen=True)
class ProcessResult:
    parts: tuple[PartResult, ...]
    """Une partie par instrument ou pupitre trouvé dans le fichier, dans son ordre."""
    skipped_pages: tuple[int, ...]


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
    detected = split(recognized.movements, config=config)
    overrides = request.overrides
    if len(detected) > 1:
        overrides = dataclasses.replace(overrides, pupitre=None)  # chaque partie a le sien
    parts = tuple(
        _finish(_best_copy(part, config), request, overrides, source.title, config)
        for part in detected
    )
    return ProcessResult(parts=parts, skipped_pages=prepared.skipped)


def _best_copy(part: DetectedPart, config: PipelineConfig) -> ValidationReport:
    """Exemplaire le mieux reconnu d'une partie imprimée plusieurs fois : le premier à égalité."""
    reports = (validate(copy.movements, config=config) for copy in part.copies)
    return min(reports, key=lambda report: (report.needs_review, len(report.issues)))


def _finish(
    report: ValidationReport,
    request: ProcessRequest,
    overrides: MetadataOverrides,
    document_title: str | None,
    config: PipelineConfig,
) -> PartResult:
    """Métadonnées, transposition éventuelle et gravure d'une partie contrôlée."""
    metadata = extract_metadata(
        report.musicxml,
        overrides=overrides,
        document_title=document_title,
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

    return PartResult(
        engravings=engrave(musicxml, PageHeader.from_metadata(metadata), config=config),
        musicxml=musicxml,
        metadata=metadata,
        issues=report.issues,
        needs_review=report.needs_review,
        transposition=transposition,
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
