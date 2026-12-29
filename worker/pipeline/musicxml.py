# music21 n'est que partiellement typé : ce module l'adapte pour que les étapes restent
# vérifiables en mode strict. Les types inconnus de music21 ne sont tolérés qu'ici.
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false
"""Lecture et écriture de MusicXML avec music21, sans valeurs inventées."""

import copy
import io
import zipfile
import zlib
from typing import Any
from xml.etree import ElementTree
from xml.etree.ElementTree import ParseError

from music21 import base, converter, defaults, expressions, interval, note, spanner, stream
from music21.musicxml.m21ToXml import GeneralObjectExporter
from music21.musicxml.xmlObjects import MusicXMLImportException

from pipeline.config import DEFAULT_CONFIG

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


_ZIP = b"PK\x03\x04"
_CONTAINER = "META-INF/container.xml"
# RuntimeError : archive chiffrée, ou compression inconnue de zipfile (NotImplementedError)
_UNREADABLE_ZIP = (zipfile.BadZipFile, zlib.error, KeyError, RuntimeError)


def decode_musicxml(data: bytes, *, max_bytes: int = DEFAULT_CONFIG.max_musicxml_bytes) -> str:
    """Document d'un fichier MusicXML, en clair (.musicxml, .xml) ou compressé (.mxl) : celui que
    désigne `META-INF/container.xml`, sinon le premier document XML de l'archive. Seule la forme
    `score-partwise`, celle qu'écrivent Audiveris et MuseScore, est acceptée. Une archive dont le
    contenu dépasse `max_bytes` est refusée avant d'être décompressée."""
    try:
        if data.startswith(_ZIP):
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                data = _read_member(archive, _root_file(archive, max_bytes), max_bytes)
        document = data.decode("utf-8")
        root = ElementTree.fromstring(document)
    except (*_UNREADABLE_ZIP, UnicodeDecodeError, ParseError) as error:
        raise MusicXmlReadError(str(error)) from error
    if root.tag != "score-partwise":
        raise MusicXmlReadError(f"document {root.tag} au lieu de score-partwise")
    return document


def _read_member(archive: zipfile.ZipFile, name: str, max_bytes: int) -> bytes:
    size = archive.getinfo(name).file_size  # zipfile ne décompresse jamais au-delà
    if size > max_bytes:
        raise MusicXmlReadError(f"{name} : {size} octets, pour {max_bytes} au plus")
    return archive.read(name)


def _root_file(archive: zipfile.ZipFile, max_bytes: int) -> str:
    names = archive.namelist()
    if _CONTAINER in names:
        container = ElementTree.fromstring(_read_member(archive, _CONTAINER, max_bytes))
        rootfile = container.find(".//rootfile")
        if rootfile is not None and rootfile.get("full-path"):
            return str(rootfile.get("full-path"))
    candidates = [name for name in names if name.endswith(".xml") or name.endswith(".musicxml")]
    candidates = [name for name in candidates if not name.startswith("META-INF/")]
    if not candidates:
        raise KeyError("aucun document MusicXML dans l'archive")
    return candidates[0]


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


def measure_content(measure: stream.Measure) -> tuple[tuple[float, float, tuple[int, ...]], ...]:
    """Ce qu'on entend dans une mesure : position, durée et hauteurs MIDI de chaque note (aucune
    pour un silence), voix comprises."""
    return tuple(
        (
            float(item.offset),
            float(item.quarterLength),
            tuple(midi_numbers(item)) if isinstance(item, note.NotRest) else (),
        )
        for item in measure.flatten().notesAndRests
    )


def replace_measure_content(
    score: stream.Score, measure: stream.Measure, donor: stream.Measure
) -> None:
    """Remplace les notes et silences d'une mesure, voix comprises, par ceux d'une autre
    (copiés), en gardant le reste : clé, armure, chiffrage, barres. Les liaisons, nuances en
    soufflet et autres signes qui tenaient aux notes retirées disparaissent avec elles."""
    removed = [*measure.notesAndRests, *measure.voices]
    gone = {id(item) for item in removed} | {
        id(inner) for item in removed if isinstance(item, stream.Stream) for inner in item.recurse()
    }
    for item in removed:
        measure.remove(item)
    for sign in list(score.recurse().getElementsByClass(spanner.Spanner)):
        if any(id(element) in gone for element in sign.getSpannedElements()):
            remove_in_place(score, sign)
    for item in [*donor.notesAndRests, *donor.voices]:
        measure.insert(item.offset, copy.deepcopy(item))


def text_expressions(score: stream.Score) -> list[expressions.TextExpression]:
    """Textes posés sur la portée (`<words>`)."""
    return list(score.recurse().getElementsByClass(expressions.TextExpression))


def remove_in_place(score: stream.Score, element: base.Music21Object) -> None:
    score.remove(element, recurse=True)
