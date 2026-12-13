"""Étape `transpose` : réécrit une partie pour un autre instrument.

L'intervalle appliqué est la différence entre les transpositions des deux instruments
(une partie de trompette Sib devient une partie de saxophone alto Mib une quinte au-dessus).
Les armures de plus de six altérations sont réécrites par enharmonie.
"""

from dataclasses import dataclass

from music21 import clef, interval, key, pitch, stream

from pipeline.errors import TransposeError
from pipeline.instruments import Clef, Instrument
from pipeline.musicxml import (
    MusicXmlReadError,
    elements_in,
    export_score,
    parse_score,
    refresh_accidentals,
    replace_in_place,
    transpose_in_place,
)

_MAX_KEY_ACCIDENTALS = 6
_SHARPS_TO_FLATS = "d2"  # do# → réb : même son, sept dièses deviennent cinq bémols
_FLATS_TO_SHARPS = "-d2"  # dob → si : même son, sept bémols deviennent cinq dièses


@dataclass(frozen=True)
class TransposeResult:
    musicxml: str
    interval: str
    """Intervalle appliqué en notation music21 : « M2 », « -m3 », « P1 »…"""
    target: Instrument


def transpose(
    musicxml: str, *, source: Instrument, target: Instrument, octave_shift: int = 0
) -> TransposeResult:
    if not (source.pitched and target.pitched):
        raise TransposeError("Les parties de percussions ne se transposent pas.")
    by = _interval_between(source, target, octave_shift)
    if by.directedName == "P1" and source.clef == target.clef:
        return TransposeResult(musicxml=musicxml, interval="P1", target=target)
    try:
        score = parse_score(musicxml)
    except MusicXmlReadError as error:
        raise TransposeError("La partition à transposer est illisible.") from error

    transpose_in_place(score, by)
    _respell_extreme_key(score)
    if source.clef != target.clef:
        for old in elements_in(score, clef.Clef):
            replace_in_place(score, old, _make_clef(target.clef))
    refresh_accidentals(score)
    return TransposeResult(musicxml=export_score(score), interval=by.directedName, target=target)


def _interval_between(
    source: Instrument, target: Instrument, octave_shift: int
) -> interval.Interval:
    reference = pitch.Pitch("C4")
    written_source = reference.transpose(source.written_interval)
    written_target = reference.transpose(target.written_interval)
    step = "P8" if octave_shift > 0 else "-P8"
    for _ in range(abs(octave_shift)):
        written_target = written_target.transpose(step)
    return interval.Interval(noteStart=written_source, noteEnd=written_target)


def _respell_extreme_key(score: stream.Score) -> None:
    signatures = elements_in(score, key.KeySignature)
    if not signatures:
        return
    sharps = signatures[0].sharps
    if sharps > _MAX_KEY_ACCIDENTALS:
        transpose_in_place(score, interval.Interval(_SHARPS_TO_FLATS))
    elif sharps < -_MAX_KEY_ACCIDENTALS:
        transpose_in_place(score, interval.Interval(_FLATS_TO_SHARPS))


def _make_clef(kind: Clef) -> clef.Clef:
    return clef.BassClef() if kind == "fa" else clef.TrebleClef()
