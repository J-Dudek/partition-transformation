# music21 n'est que partiellement typé : ce module l'adapte pour que les étapes restent
# vérifiables en mode strict. Les types inconnus de music21 ne sont tolérés qu'ici.
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false
"""Lecture et écriture de MusicXML avec music21, sans valeurs inventées."""

import copy
from typing import Any
from xml.etree import ElementTree
from xml.etree.ElementTree import ParseError

from music21 import base, converter, defaults, expressions, interval, note, stream
from music21.musicxml.m21ToXml import GeneralObjectExporter
from music21.musicxml.xmlObjects import MusicXMLImportException

type AnyStream = stream.Stream[Any]


class MusicXmlReadError(Exception):
    """Le document n'est pas un MusicXML lisible."""


def parse_score(document: str) -> stream.Score:
    try:
        parsed = converter.parseData(document, format="musicxml")
    except (ParseError, MusicXMLImportException, converter.ConverterException) as error:
        raise MusicXmlReadError(str(error)) from error
    if not isinstance(parsed, stream.Score):
        raise MusicXmlReadError("le document ne contient pas de partition")
    return parsed


def write_tree(root: ElementTree.Element) -> str:
    """Document MusicXML d'un arbre retouché sans music21 (sa déclaration DOCTYPE en moins)."""
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ElementTree.tostring(
        root, encoding="unicode"
    )


def export_score(score: stream.Score) -> str:
    """Exporte fidèlement : ni silences ajoutés, ni titre ou compositeur par défaut."""
    exporter = GeneralObjectExporter(score)
    exporter.makeNotation = False
    exported: bytes = exporter.parse()
    xml = exported.decode("utf-8")
    info = score.metadata
    if info is None or not (info.title or info.movementName):
        xml = xml.replace(f"<movement-title>{defaults.title}</movement-title>", "", 1)
    if info is None or not info.composer:
        xml = xml.replace(f'<creator type="composer">{defaults.author}</creator>', "", 1)
    return xml


def notes_in(container: AnyStream) -> list[note.NotRest]:
    """Notes et accords, à toute profondeur (voix, mesures…)."""
    return list(container.recurse().notes)


def elements_in[T: base.Music21Object](container: AnyStream, kind: type[T]) -> list[T]:
    """Éléments d'un type donné, à toute profondeur."""
    return list(container.recurse().getElementsByClass(kind))


def midi_numbers(element: note.NotRest) -> list[int]:
    """Hauteurs MIDI d'une note ou d'un accord."""
    return [int(pitch.midi) for pitch in element.pitches]


def measures_in(part: AnyStream) -> list[stream.Measure]:
    return list(part.getElementsByClass(stream.Measure))


def append(container: AnyStream, element: base.Music21Object) -> None:
    container.append(element)


def transpose_in_place(score: stream.Score, by: interval.Interval) -> None:
    """Transpose hauteurs et armures."""
    score.transpose(by, inPlace=True)


def replace_in_place(score: stream.Score, old: base.Music21Object, new: base.Music21Object) -> None:
    score.replace(old, new, recurse=True)


def refresh_accidentals(score: stream.Score) -> None:
    """Recalcule les altérations à afficher d'après l'armure et les notes précédentes."""
    for part in score.parts:
        part.makeAccidentals(inPlace=True, overrideStatus=True)


def merge_parts(score: stream.Score, name: str | None, measures: list[stream.Measure]) -> None:
    """Remplace toutes les parties par une seule, faite des mesures données (copiées)."""
    first = score.parts[0]
    merged = stream.Part()
    merged.partName = name
    merged.partAbbreviation = first.partAbbreviation
    for measure in measures:
        merged.append(copy.deepcopy(measure))
    for part in list(score.parts):
        score.remove(part)
    score.insert(0, merged)


def text_expressions(score: stream.Score) -> list[expressions.TextExpression]:
    """Textes posés sur la portée (`<words>`)."""
    return list(score.recurse().getElementsByClass(expressions.TextExpression))


def remove_in_place(score: stream.Score, element: base.Music21Object) -> None:
    score.remove(element, recurse=True)
