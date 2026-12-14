"""Étape `validate` : contrôle la musique reconnue et fusionne les mouvements.

Les anomalies sont rapportées sans être corrigées : un musicien relit la partie si
`needs_review` est vrai. Seules les erreurs de lecture sans ambiguïté sont réparées (voir
`_repair`). Seul un résultat inexploitable lève `ValidationError`.
"""

import copy
import re
from collections.abc import Iterator, Sequence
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
_LETTER_OR_TEMPO = re.compile(r"[^\W\d_]|=")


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
        document, fixed = _repair(movement, config)
        repaired.append(document)
        issues.extend(fixed)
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


def _repair(document: str, config: PipelineConfig) -> tuple[str, list[Issue]]:
    """Retire ce qu'Audiveris a lu à tort sans ambiguïté possible :

    - les textes sans lettre posés sur la portée (numéros de mesure, traits, taches) ;
    - les indications d'octave sans fin ou sans début : le numéro de mesure « 8 » lu comme un
      « 8va » jamais refermé faisait graver toute la suite une octave trop bas (les hauteurs
      écrites par Audiveris restent celles imprimées) ;
    - les paroles isolées d'une partie instrumentale : une nuance ou l'avis de copyright lus
      sous les notes.

    Seul ce qui touche à la musique est signalé, par un avertissement.
    """
    try:
        root = ElementTree.fromstring(document)
    except ElementTree.ParseError:
        return document, []  # refusé ensuite par `_parse`
    names = {part.get("id"): part.findtext("part-name") for part in root.iter("score-part")}
    misread: list[_Placed] = []
    issues: list[Issue] = []
    for part in root.iter("part"):
        name = names.get(part.get("id")) or None
        markings = list(_markings(part, name))
        shifts = _incomplete_octave_shifts(markings)
        lyrics = _stray_lyrics(part, name, config)
        misread += [marking for marking in markings if _is_stray_text(marking.element)]
        misread += shifts + lyrics
        issues += [
            shift.issue(
                "octave-incomplete",
                "indication d'octave (8va, 8vb) incomplète, ignorée : c'est souvent un numéro "
                "de mesure mal lu.",
            )
            for shift in shifts
        ]
        issues += [
            lyric.issue(
                "paroles-isolees",
                f"parole « {_lyric_text(lyric.element)} » isolée, ignorée : c'est souvent une "
                "nuance ou un texte du bas de la page mal lu.",
            )
            for lyric in lyrics
        ]
    if not misread:
        return document, []
    for item in misread:
        item.remove()
    for measure in {id(item.measure): item.measure for item in misread}.values():
        _drop_empty_directions(measure)
    return write_tree(root), issues


@dataclass(frozen=True)
class _Placed:
    """Élément lu par Audiveris, avec la mesure et l'élément qui le portent."""

    part: str | None
    measure: ElementTree.Element
    parent: ElementTree.Element
    element: ElementTree.Element

    def remove(self) -> None:
        self.parent.remove(self.element)

    def issue(self, code: str, problem: str) -> Issue:
        number = self.measure.get("number", "")
        measure = int(number) if number.isdigit() else None
        where = f"Mesure {number} : " if measure is not None else ""
        return Issue(Severity.WARNING, code, where + problem, measure, self.part)


def _markings(part: ElementTree.Element, name: str | None) -> Iterator[_Placed]:
    """Indications posées sur la portée (texte, nuance, octave…), dans l'ordre de la partie."""
    for measure in part.iter("measure"):
        for direction_type in measure.iterfind("direction/direction-type"):
            for element in direction_type:
                yield _Placed(name, measure, direction_type, element)


def _is_stray_text(element: ElementTree.Element) -> bool:
    """Texte sans lettre : un numéro de mesure ou un trait lu par l'OCR (« 10 », « ____> »).
    Une indication de tempo (« ♩ = 120 ») est gardée."""
    return element.tag == "words" and not _LETTER_OR_TEMPO.search(element.text or "")


def _incomplete_octave_shifts(markings: Sequence[_Placed]) -> list[_Placed]:
    """Indications d'octave d'une partie sans fin ou sans début."""
    incomplete: list[_Placed] = []
    pending: dict[str, list[_Placed]] = {}  # indications ouvertes, par numéro
    for marking in markings:
        if marking.element.tag != "octave-shift":
            continue
        number, kind = marking.element.get("number", "1"), marking.element.get("type")
        if kind in _OCTAVE_SHIFT_STARTS:
            incomplete.extend(pending.pop(number, []))
            pending[number] = [marking]
        elif number not in pending:
            incomplete.append(marking)
        elif kind == "stop":
            del pending[number]
        else:
            pending[number].append(marking)
    incomplete.extend(shift for shifts in pending.values() for shift in shifts)
    return incomplete


def _stray_lyrics(
    part: ElementTree.Element, name: str | None, config: PipelineConfig
) -> list[_Placed]:
    """Paroles d'une partie dont trop peu de notes en portent pour qu'elle soit chantée."""
    notes = [
        (measure, note)
        for measure in part.iter("measure")
        for note in measure.iterfind("note")
        if note.find("rest") is None
    ]
    lyrics = [
        _Placed(name, measure, note, lyric)
        for measure, note in notes
        for lyric in note.iterfind("lyric")
    ]
    sung = sum(1 for _, note in notes if note.find("lyric") is not None)
    return [] if sung >= config.min_lyrics_ratio * len(notes) else lyrics


def _lyric_text(lyric: ElementTree.Element) -> str:
    """Texte d'une parole, sans sa syllabe (« single », « end »…)."""
    return " ".join(" ".join(text.text or "" for text in lyric.iterfind("text")).split())


def _drop_empty_directions(measure: ElementTree.Element) -> None:
    for direction in measure.findall("direction"):
        for direction_type in direction.findall("direction-type"):
            if not len(direction_type):
                direction.remove(direction_type)
        if direction.find("direction-type") is None:
            measure.remove(direction)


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
        # le chiffrage posé dans la mesure, sinon le dernier en vigueur (le contexte ne voit pas
        # celui de la mesure elle-même)
        signature = measure.timeSignature or measure.getContextByClass(meter.TimeSignature)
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
