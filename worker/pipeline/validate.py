"""Étape `validate` : contrôle la musique reconnue et fusionne les mouvements.

Les anomalies sont rapportées sans être corrigées : un musicien relit la partie si
`needs_review` est vrai. Seules les erreurs de lecture sans ambiguïté sont réparées, avec un
avertissement (indication d'octave sans début ou sans fin). Seul un résultat inexploitable
lève `ValidationError`.
"""

import copy
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from fractions import Fraction
from xml.etree import ElementTree

from music21 import clef, meter, stream

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.errors import ValidationError
from pipeline.musicxml import (
    MusicXmlReadError,
    append,
    elements_in,
    export_score,
    measures_in,
    merge_parts,
    midi_numbers,
    notes_in,
    parse_score,
    write_tree,
)

_LOWEST_MIDI = 21  # la0, plus grave note du piano
_HIGHEST_MIDI = 108  # do8, plus aiguë note du piano
_OCTAVE_SHIFT_STARTS = frozenset({"up", "down"})


class Severity(StrEnum):
    WARNING = "avertissement"
    ERROR = "erreur"


@dataclass(frozen=True)
class Issue:
    severity: Severity
    code: str
    """Identifiant stable, utilisable par l'API et l'interface."""
    message: str
    measure: int | None = None
    part: str | None = None


@dataclass(frozen=True)
class ValidationReport:
    musicxml: str
    issues: tuple[Issue, ...]
    part_count: int
    measure_count: int
    note_count: int

    @property
    def needs_review(self) -> bool:
        return any(issue.severity is Severity.ERROR for issue in self.issues)


def validate(
    movements: Sequence[str], *, config: PipelineConfig = DEFAULT_CONFIG
) -> ValidationReport:
    issues: list[Issue] = []
    repaired: list[str] = []
    for movement in movements:
        document, dropped = _drop_incomplete_octave_shifts(movement)
        repaired.append(document)
        issues.extend(dropped)
    scores = [_parse(document) for document in repaired]
    if not scores or not any(notes_in(score) for score in scores):
        raise ValidationError("Aucune note n'a été reconnue dans la partition.")

    score = scores[0]
    rewritten = len(scores) > 1
    if rewritten:
        issues.extend(_merge(score, scores[1:]))
    if _join_relay_parts(score):
        rewritten = True

    parts = list(score.parts)
    measure_issues: list[Issue] = []
    total_measures = 0
    for part in parts:
        name = part.partName or None
        measures = measures_in(part)
        total_measures += len(measures)
        issues.extend(_check_part_context(part, name))
        measure_issues.extend(_check_durations(measures, name))
        issues.extend(_check_range(measures, name))
    issues.extend(measure_issues)

    faulty = {(issue.part, issue.measure) for issue in measure_issues}
    if total_measures and len(faulty) / total_measures > config.max_invalid_measure_ratio:
        issues.append(
            Issue(
                Severity.ERROR,
                "trop-de-mesures-fausses",
                f"{len(faulty)} mesures sur {total_measures} ont une durée incorrecte : "
                "la reconnaissance doit être relue.",
            )
        )

    return ValidationReport(
        musicxml=export_score(score) if rewritten else repaired[0],
        issues=tuple(sorted(issues, key=_issue_order)),
        part_count=len(parts),
        measure_count=len(measures_in(parts[0])) if parts else 0,
        note_count=len(notes_in(score)),
    )


def _drop_incomplete_octave_shifts(document: str) -> tuple[str, list[Issue]]:
    """Retire les indications d'octave sans fin ou sans début, une à une signalée.

    Audiveris lit parfois le numéro de mesure « 8 » imprimé au-dessus de la portée comme un
    « 8va » qu'il ne referme jamais : toute la suite serait gravée une octave trop bas. Les
    hauteurs qu'il écrit restent celles imprimées : l'indication est seulement ignorée.
    """
    try:
        root = ElementTree.fromstring(document)
    except ElementTree.ParseError:
        return document, []  # refusé ensuite par `_parse`
    names = {part.get("id"): part.findtext("part-name") for part in root.iter("score-part")}
    incomplete: list[_OctaveShift] = []
    for part in root.iter("part"):
        name = names.get(part.get("id")) or None
        pending: dict[str, list[_OctaveShift]] = {}  # indications ouvertes, par numéro
        for measure in part.iter("measure"):
            for direction in measure.findall("direction"):
                for direction_type in direction.findall("direction-type"):
                    shift = direction_type.find("octave-shift")
                    if shift is None:
                        continue
                    found = _OctaveShift(name, measure, direction, direction_type)
                    number, kind = shift.get("number", "1"), shift.get("type")
                    if kind in _OCTAVE_SHIFT_STARTS:
                        incomplete.extend(pending.pop(number, []))
                        pending[number] = [found]
                    elif number not in pending:
                        incomplete.append(found)
                    elif kind == "stop":
                        del pending[number]
                    else:
                        pending[number].append(found)
        incomplete.extend(shift for shifts in pending.values() for shift in shifts)
    if not incomplete:
        return document, []
    for shift in incomplete:
        shift.remove()
    return write_tree(root), [shift.issue() for shift in incomplete]


@dataclass(frozen=True)
class _OctaveShift:
    """Indication d'octave lue par Audiveris, et l'élément qui la porte."""

    part: str | None
    measure: ElementTree.Element
    direction: ElementTree.Element
    direction_type: ElementTree.Element

    def remove(self) -> None:
        self.direction.remove(self.direction_type)
        if self.direction.find("direction-type") is None:
            self.measure.remove(self.direction)

    def issue(self) -> Issue:
        number = self.measure.get("number", "")
        measure = int(number) if number.isdigit() else None
        where = f"Mesure {number} : " if measure is not None else ""
        return Issue(
            Severity.WARNING,
            "octave-incomplete",
            f"{where}indication d'octave (8va, 8vb) incomplète, ignorée : c'est souvent un "
            "numéro de mesure mal lu.",
            measure,
            self.part,
        )


def _parse(document: str) -> stream.Score:
    try:
        return parse_score(document)
    except MusicXmlReadError as error:
        raise ValidationError("Le résultat de la reconnaissance est illisible.") from error


def _merge(score: stream.Score, others: Sequence[stream.Score]) -> list[Issue]:
    """Ajoute les mesures des mouvements suivants à la fin des parties du premier."""
    issues: list[Issue] = []
    parts = list(score.parts)
    for position, other in enumerate(others, start=2):
        other_parts = list(other.parts)
        if len(other_parts) != len(parts):
            issues.append(
                Issue(
                    Severity.ERROR,
                    "parties-incoherentes",
                    f"Le mouvement {position} contient {len(other_parts)} parties au lieu de "
                    f"{len(parts)} : vérifiez l'ordre et le contenu des pages.",
                )
            )
        for part, other_part in zip(parts, other_parts, strict=False):
            numbers = [m.number for m in measures_in(part)]
            next_number = max(numbers, default=0) + 1
            for offset, measure in enumerate(measures_in(other_part)):
                moved = copy.deepcopy(measure)
                moved.number = next_number + offset
                append(part, moved)
    return issues


def _join_relay_parts(score: stream.Score) -> bool:
    """Réunit des parties qui se relaient sans jamais jouer ensemble.

    Une partie séparée imprime souvent le nom complet de l'instrument au premier système
    (« Trompette 2 ») et son abréviation ensuite (« Tpt ») : Audiveris y voit deux parties,
    chacune muette quand l'autre joue. Elles n'en font qu'une si, mesure par mesure, une seule
    au plus contient des notes. Le nom le plus long (le nom complet) est gardé.
    """
    parts = list(score.parts)
    if len(parts) < 2:
        return False
    columns = [measures_in(part) for part in parts]
    if len({len(column) for column in columns}) != 1:
        return False
    chosen: list[stream.Measure] = []
    for row in zip(*columns, strict=True):
        playing = [measure for measure in row if notes_in(measure)]
        if len(playing) > 1:
            return False
        chosen.append(playing[0] if playing else row[0])
    name = max((part.partName or "" for part in parts), key=len) or None
    merge_parts(score, name, chosen)
    return True


def _check_part_context(part: stream.Part, name: str | None) -> list[Issue]:
    issues: list[Issue] = []
    if not elements_in(part, meter.TimeSignature):
        issues.append(
            Issue(
                Severity.WARNING,
                "chiffrage-absent",
                "Aucun chiffrage de mesure reconnu.",
                None,
                name,
            )
        )
    if not elements_in(part, clef.Clef):
        issues.append(Issue(Severity.WARNING, "cle-absente", "Aucune clé reconnue.", None, name))
    return issues


def _check_durations(measures: Sequence[stream.Measure], name: str | None) -> list[Issue]:
    issues: list[Issue] = []
    for position, measure in enumerate(measures):
        signature = measure.getContextByClass(meter.TimeSignature)
        if signature is None:
            continue
        expected = Fraction(signature.barDuration.quarterLength)
        actual = Fraction(measure.highestTime)
        is_edge = position in (0, len(measures) - 1)
        if actual == expected or (is_edge and actual < expected):
            continue
        issues.append(
            Issue(
                Severity.WARNING,
                "duree-mesure",
                f"Mesure {measure.number} : {_quarters(actual)} au lieu de "
                f"{_quarters(expected)} pour une mesure à {signature.ratioString}.",
                measure.number,
                name,
            )
        )
    return issues


def _check_range(measures: Sequence[stream.Measure], name: str | None) -> list[Issue]:
    issues: list[Issue] = []
    for measure in measures:
        heights = [midi for n in notes_in(measure) for midi in midi_numbers(n)]
        if any(not _LOWEST_MIDI <= midi <= _HIGHEST_MIDI for midi in heights):
            issues.append(
                Issue(
                    Severity.WARNING,
                    "note-improbable",
                    f"Mesure {measure.number} : note hors de toute tessiture.",
                    measure.number,
                    name,
                )
            )
    return issues


def _quarters(value: Fraction) -> str:
    text = f"{float(value):g}".replace(".", ",")
    return f"{text} noire{'s' if value > 1 else ''}"


def _issue_order(issue: Issue) -> tuple[int, int, str]:
    return (issue.measure or 0, 0 if issue.severity is Severity.ERROR else 1, issue.code)
