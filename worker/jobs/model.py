"""Jobs de traitement tels que la file les décrit, et résultats tels que l'API les lit."""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from pipeline.config import Orientation
from pipeline.layout import LayoutSettings
from pipeline.metadata import MetadataOverrides
from pipeline.process import Correction, Engraving, PartResult, ProcessRequest
from pipeline.render_pdf import PageHeader
from pipeline.validate import Issue

type Json = dict[str, Json] | list[Json] | str | int | float | bool | None
type JsonObject = dict[str, Json]


@dataclass(frozen=True)
class Job:
    id: uuid.UUID
    source_path: str
    original_filename: str | None
    overrides: MetadataOverrides
    target_instrument: str | None
    octave_shift: int
    attempts: int
    """Nombre de tentatives, celle en cours comprise."""
    max_attempts: int

    def request(self, data: bytes) -> ProcessRequest:
        return ProcessRequest(
            data=data,
            filename=self.original_filename,
            overrides=self.overrides,
            target=self.target_instrument,
            octave_shift=self.octave_shift,
        )


@dataclass(frozen=True)
class EngraveJob:
    """Nouvelle gravure d'une partie déjà reconnue, avec les réglages du musicien."""

    id: uuid.UUID
    musicxml_path: str
    header: PageHeader
    layouts: Mapping[Orientation, LayoutSettings]
    attempts: int
    max_attempts: int


@dataclass(frozen=True)
class CorrectJob:
    """MusicXML corrigé par le musicien, envoyé à la place de la lecture d'Audiveris : contrôlé
    puis gravé avec l'en-tête et les réglages de la partie. `correction_path` : le fichier envoyé,
    rangé par l'API à `ResultPaths.correction`."""

    id: uuid.UUID
    correction_path: str
    header: PageHeader
    layouts: Mapping[Orientation, LayoutSettings]
    attempts: int
    max_attempts: int


type QueuedJob = Job | EngraveJob | CorrectJob


@dataclass(frozen=True)
class PartOutput:
    """Une partie rangée sur le volume, et la description de son résultat pour l'API."""

    job_id: uuid.UUID
    pdf_paths: Mapping[Orientation, str]
    musicxml_path: str
    result: JsonObject


@dataclass(frozen=True)
class JobSuccess:
    parts: tuple[PartOutput, ...]
    """Parties du fichier, dans son ordre : la première dans le job lui-même, chacune des
    suivantes dans un nouveau job réussi, du même fichier déposé (voir `part_job_id`)."""


def part_job_id(job_id: uuid.UUID, number: int) -> uuid.UUID:
    """Job de la partie `number` (à partir de 1) du fichier déposé pour `job_id` : ce job pour
    la première, un identifiant tiré de lui pour les suivantes, le même à chaque tentative."""
    return job_id if number == 1 else uuid.uuid5(job_id, f"partie-{number}")


@dataclass(frozen=True)
class EngravingSuccess:
    """Regravure réussie : nouveaux PDF et nouvelle description des gravures."""

    pdf_paths: Mapping[Orientation, str]
    engravings: JsonObject


@dataclass(frozen=True)
class CorrectionSuccess:
    """Correction prise en compte : la partition reconnue est remplacée à sa place, les PDF
    aussi ; `result_update` donne ce qui change dans la description du résultat (contrôle et
    gravures ; le reste, dont les métadonnées, est gardé)."""

    pdf_paths: Mapping[Orientation, str]
    result_update: JsonObject


type Success = JobSuccess | EngravingSuccess | CorrectionSuccess


def describe_result(part: PartResult, *, skipped_pages: Sequence[int]) -> JsonObject:
    """Résultat d'une partie, tel que l'API le lit (`contracts/job-result.example.json`)."""
    metadata = part.metadata
    return {
        "metadata": {
            "title": metadata.title,
            "composer": metadata.composer,
            "arranger": metadata.arranger,
            "part_name": metadata.part_name,
            "instrument": metadata.instrument.key if metadata.instrument else None,
            "pupitre": metadata.pupitre,
            "part_label": metadata.part_label,
        },
        "issues": describe_issues(part.issues),
        "needs_review": part.needs_review,
        "engravings": describe_engravings(part.engravings),
        "transposition": part.transposition,
        "skipped_pages": list(skipped_pages),
        "original_pages": len(part.originals),
        "measures": [
            {
                "measure": box.measure,
                "page": box.page,
                "x": round(box.x, 4),
                "y": round(box.y, 4),
                "width": round(box.width, 4),
                "height": round(box.height, 4),
            }
            for box in part.measure_boxes
        ],
        "corrected": False,
    }


def describe_correction(correction: Correction) -> JsonObject:
    """Clés du résultat qu'une correction remplace (`corrected` : la partie vient du musicien)."""
    return {
        "issues": describe_issues(correction.issues),
        "needs_review": correction.needs_review,
        "engravings": describe_engravings(correction.engravings),
        "corrected": True,
    }


def describe_issues(issues: Iterable[Issue]) -> list[Json]:
    return [
        {
            "severity": issue.severity.value,
            "code": issue.code,
            "message": issue.message,
            "measure": issue.measure,
            "part": issue.part,
        }
        for issue in issues
    ]


def describe_engravings(engravings: Iterable[Engraving]) -> JsonObject:
    return {
        engraving.orientation.value: {
            "page_count": engraving.page_count,
            "staff_height_mm": round(engraving.staff_height_mm, 2),
            "layout": {
                "staff_height_mm": engraving.layout.staff_height_mm,
                "system_spacing": engraving.layout.system_spacing,
                "measures_per_system": engraving.layout.measures_per_system,
                "single_page": engraving.layout.single_page,
            },
        }
        for engraving in engravings
    }


def parse_layouts(stored: Json) -> dict[Orientation, LayoutSettings]:
    """Réglages par sens tels que l'API les range (colonne `layout`) ; absents = automatiques."""
    if not isinstance(stored, dict):
        return {}
    layouts: dict[Orientation, LayoutSettings] = {}
    for orientation in Orientation:
        settings = stored.get(orientation.value)
        if isinstance(settings, dict):
            height = _number(settings.get("staff_height_mm"))
            layouts[orientation] = LayoutSettings(
                staff_height_mm=None if height is None else float(height),
                system_spacing=_integer(settings.get("system_spacing")),
                measures_per_system=_integer(settings.get("measures_per_system")),
                single_page=settings.get("single_page") is True,
            )
    return layouts


def header_from_metadata(metadata: Json) -> PageHeader:
    """En-tête des pages, d'après les métadonnées enregistrées au premier traitement."""
    if not isinstance(metadata, dict):
        raise ValueError("métadonnées absentes du résultat")

    def text(key: str) -> str | None:
        value = metadata.get(key)
        return value if isinstance(value, str) else None

    return PageHeader(
        title=text("title") or "",
        part_label=text("part_label") or "",
        composer=text("composer"),
        arranger=text("arranger"),
    )


def _number(value: Json) -> int | float | None:
    return value if isinstance(value, int | float) and not isinstance(value, bool) else None


def _integer(value: Json) -> int | None:
    number = _number(value)
    return None if number is None else int(number)
