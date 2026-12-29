"""Enchaînement des étapes : d'un fichier déposé aux parties A5 prêtes à imprimer, gravées en
vertical et en horizontal. Un fichier qui enchaîne plusieurs parties (une par instrument ou
pupitre) en donne autant ; les exemplaires d'une partie imprimée plusieurs fois se combinent."""

import dataclasses
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from pipeline.collate import collate
from pipeline.config import DEFAULT_CONFIG, Orientation, PipelineConfig
from pipeline.errors import MetadataError, TransposeError, ValidationError
from pipeline.ingest import ingest
from pipeline.instruments import get_instrument
from pipeline.layout import LayoutSettings, layout
from pipeline.locate import MeasureBox, locate_measures
from pipeline.metadata import (
    MetadataOverrides,
    ScoreMetadata,
    drop_title_echo,
    extract_metadata,
)
from pipeline.musicxml import MusicXmlReadError, decode_musicxml
from pipeline.omr import CommandRunner, recognize, run_command
from pipeline.preprocess import PreprocessedPage, preprocess
from pipeline.render_pdf import PageHeader, render_pdf
from pipeline.split import DetectedPart, Excerpt, split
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
    originals: tuple[bytes, ...] = ()
    """Pages de l'original d'où vient la partie (JPEG), dans l'ordre ; aucune si les pages
    rendues par Audiveris n'ont pas pu être appariées aux images."""
    measure_boxes: tuple[MeasureBox, ...] = ()
    """Cadre de chaque mesure sur ces pages, quand Audiveris les a placées sans ambiguïté."""

    def engraving(self, orientation: Orientation) -> Engraving:
        return next(
            engraving for engraving in self.engravings if engraving.orientation is orientation
        )


@dataclass(frozen=True)
class ProcessResult:
    parts: tuple[PartResult, ...]
    """Une partie par instrument ou pupitre trouvé dans le fichier, dans son ordre."""
    skipped_pages: tuple[int, ...]


@dataclass(frozen=True)
class Correction:
    """Partie corrigée par le musicien (dans MuseScore, d'après le MusicXML téléchargé),
    contrôlée de nouveau et regravée."""

    engravings: tuple[Engraving, ...]
    musicxml: str
    issues: tuple[Issue, ...]
    needs_review: bool


NOT_MUSICXML = (
    "Ce fichier n'est pas un MusicXML lisible : exportez la partition depuis MuseScore au format "
    "MusicXML (.musicxml ou .mxl)."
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
    detected = split(recognized.movements, config=config)
    overrides = request.overrides
    if len(detected) > 1:
        overrides = dataclasses.replace(overrides, pupitre=None)  # chaque partie a le sien
    scans = _scans(prepared.pages, detected)
    parts: list[PartResult] = []
    for part in detected:
        chosen, report = _combined(part, config)
        originals = tuple(scans[sheet] for sheet in chosen.sheets) if scans else ()
        boxes = (
            locate_measures(chosen, report.musicxml, recognized.layouts, config=config)
            if originals
            else ()
        )
        parts.append(
            _finish(
                report,
                originals,
                boxes,
                request=request,
                overrides=overrides,
                document_title=source.title,
                config=config,
            )
        )
    return ProcessResult(parts=tuple(parts), skipped_pages=prepared.skipped)


def _scans(pages: Sequence[PreprocessedPage], detected: Sequence[DetectedPart]) -> list[bytes]:
    """Original de chaque page reconnue, si Audiveris a rendu une page par image ; rien sinon
    (une image écartée par Audiveris décalerait toutes les suivantes). Les instruments d'un
    conducteur partagent ses pages : chacune ne compte qu'une fois."""
    recognized = {sheet for part in detected for copy in part.copies for sheet in copy.sheets}
    return [page.original for page in pages] if len(recognized) == len(pages) else []


def _combined(part: DetectedPart, config: PipelineConfig) -> tuple[Excerpt, ValidationReport]:
    """Exemplaires d'une partie contrôlés puis combinés mesure par mesure ; le mieux reconnu (le
    premier à égalité) sert de base et donne ses pages originales."""
    checked = sorted(
        ((copy, validate(copy.movements, config=config)) for copy in part.copies),
        key=lambda pair: (pair[1].needs_review, len(pair[1].issues)),
    )
    base = checked[0][0]
    return base, collate([report for _, report in checked], config=config)


def _finish(
    report: ValidationReport,
    originals: tuple[bytes, ...],
    measure_boxes: tuple[MeasureBox, ...],
    *,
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
        originals=originals,
        measure_boxes=measure_boxes,
    )


def correct(
    data: bytes,
    header: PageHeader,
    *,
    layouts: Mapping[Orientation, LayoutSettings] | None = None,
    config: PipelineConfig = DEFAULT_CONFIG,
) -> Correction:
    """Remplace la lecture d'Audiveris par le MusicXML corrigé du musicien, sans nouvelle
    reconnaissance : contrôle, puis gravure avec le même en-tête et les mêmes réglages. La partie
    est déjà écrite pour son instrument (transposée s'il le fallait)."""
    try:
        document = decode_musicxml(data, max_bytes=config.max_musicxml_bytes)
    except MusicXmlReadError as error:
        raise ValidationError(NOT_MUSICXML, details=str(error)) from error
    report = validate([document], config=config, repair=False)  # le musicien fait foi
    return Correction(
        engravings=engrave(report.musicxml, header, layouts=layouts, config=config),
        musicxml=report.musicxml,
        issues=report.issues,
        needs_review=report.needs_review,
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
