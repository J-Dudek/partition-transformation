import re

import pytest
from music21 import clef, key, note

from pipeline.errors import TransposeError
from pipeline.instruments import get_instrument
from pipeline.musicxml import elements_in, notes_in, parse_score
from pipeline.transpose import transpose
from tests.builders import build_score_xml


def _notes(musicxml: str) -> list[str]:
    score = parse_score(musicxml)
    return [n.nameWithOctave for n in notes_in(score) if isinstance(n, note.Note)]


def _key(musicxml: str) -> int:
    return elements_in(parse_score(musicxml), key.KeySignature)[0].sharps


def _clef(musicxml: str) -> str | None:
    return elements_in(parse_score(musicxml), clef.Clef)[0].sign


def test_une_partie_en_ut_est_ecrite_pour_trompette_sib(concert_scale_xml: str) -> None:
    result = transpose(
        concert_scale_xml, source=get_instrument("flute"), target=get_instrument("trompette-sib")
    )
    assert result.interval == "M2"
    assert _key(result.musicxml) == 2
    assert _notes(result.musicxml)[:4] == ["D4", "G#4", "G4", "C5"]


def test_les_alterations_affichees_suivent_la_nouvelle_armure(concert_scale_xml: str) -> None:
    result = transpose(
        concert_scale_xml, source=get_instrument("flute"), target=get_instrument("trompette-sib")
    )
    first_measure = result.musicxml.split("</measure>")[0]
    assert re.findall(r"<accidental>(\w+)</accidental>", first_measure) == [
        "sharp",
        "natural",
        "natural",
    ]


def test_une_partie_de_trompette_sib_passe_au_saxophone_alto_mib() -> None:
    trumpet = build_score_xml(measures=1, key_sharps=2, pattern=(("D4", 1.0),))
    result = transpose(
        trumpet, source=get_instrument("trompette-sib"), target=get_instrument("saxophone-alto")
    )
    assert result.interval == "P5"
    assert _key(result.musicxml) == 3
    assert set(_notes(result.musicxml)) == {"A4"}


def test_une_octave_peut_etre_retiree_pour_rester_dans_la_tessiture(
    concert_scale_xml: str,
) -> None:
    result = transpose(
        concert_scale_xml,
        source=get_instrument("flute"),
        target=get_instrument("saxophone-alto"),
        octave_shift=-1,
    )
    assert _notes(result.musicxml)[0] == "A3"


def test_une_armure_a_sept_dieses_est_reecrite_en_bemols() -> None:
    concert = build_score_xml(measures=1, key_sharps=5, pattern=(("B4", 1.0),))
    result = transpose(
        concert, source=get_instrument("flute"), target=get_instrument("trompette-sib")
    )
    assert _key(result.musicxml) == -5
    assert set(_notes(result.musicxml)) == {"D-5"}


def test_une_armure_a_sept_bemols_est_reecrite_en_dieses() -> None:
    trumpet = build_score_xml(measures=1, key_sharps=-5, pattern=(("D-5", 1.0),))
    result = transpose(
        trumpet, source=get_instrument("trompette-sib"), target=get_instrument("trompette-ut")
    )
    assert _key(result.musicxml) == 5
    assert set(_notes(result.musicxml)) == {"B4"}


def test_la_cle_change_avec_l_instrument() -> None:
    trombone = build_score_xml(measures=1, bass_clef=True, pattern=(("C3", 1.0),))
    result = transpose(
        trombone, source=get_instrument("trombone"), target=get_instrument("trombone-sib")
    )
    assert result.interval == "M9"
    assert _clef(result.musicxml) == "G"
    assert set(_notes(result.musicxml)) == {"D4"}


def test_sans_changement_d_instrument_la_partie_est_inchangee(short_part_xml: str) -> None:
    trumpet = get_instrument("trompette-sib")
    result = transpose(short_part_xml, source=trumpet, target=trumpet)
    assert result.musicxml == short_part_xml
    assert result.interval == "P1"


def test_les_percussions_ne_se_transposent_pas(short_part_xml: str) -> None:
    with pytest.raises(TransposeError, match="percussions"):
        transpose(
            short_part_xml,
            source=get_instrument("percussions"),
            target=get_instrument("trompette-sib"),
        )


def test_un_document_illisible_est_refuse() -> None:
    with pytest.raises(TransposeError, match="illisible"):
        transpose("<oups", source=get_instrument("flute"), target=get_instrument("trompette-sib"))
