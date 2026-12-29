import pytest

from pipeline.musicxml import (
    MusicXmlReadError,
    decode_musicxml,
    export_score,
    measures_in,
    parse_score,
)
from tests.builders import build_mxl, build_score_xml


def test_l_export_n_invente_ni_titre_ni_compositeur() -> None:
    score = parse_score(build_score_xml(measures=1, title=None, composer=None))
    xml = export_score(score)
    assert "Music21" not in xml
    assert "<movement-title>" not in xml


def test_l_export_conserve_titre_et_compositeur(short_part_xml: str) -> None:
    xml = export_score(parse_score(short_part_xml))
    assert "Marche d'essai" in xml
    assert "Anonyme" in xml


def test_l_export_ne_complete_pas_les_mesures_incompletes() -> None:
    score = parse_score(build_score_xml(measures=2, broken_measures=[1]))
    first = measures_in(parse_score(export_score(score)).parts[0])[0]
    assert first.highestTime < 4


def test_un_musicxml_se_lit_en_clair_ou_compresse(short_part_xml: str) -> None:
    assert decode_musicxml(short_part_xml.encode("utf-8")) == short_part_xml
    assert decode_musicxml(build_mxl(short_part_xml)) == short_part_xml
    assert decode_musicxml(build_mxl(short_part_xml, container=False)) == short_part_xml


@pytest.mark.parametrize(
    "data",
    [
        b"%PDF-1.7 une partition imprimee",
        b"<score-timewise/>",
        b"<score-partwise",
        "<score-partwise>é</score-partwise>".encode("latin-1"),
        b"PK\x03\x04 archive tronquee",
    ],
)
def test_ce_qui_n_est_pas_un_musicxml_est_refuse(data: bytes) -> None:
    with pytest.raises(MusicXmlReadError):
        decode_musicxml(data)


def test_une_archive_demesuree_une_fois_decompressee_est_refusee(short_part_xml: str) -> None:
    size = len(short_part_xml.encode("utf-8"))
    archive = build_mxl(short_part_xml)

    assert decode_musicxml(archive, max_bytes=size) == short_part_xml
    with pytest.raises(MusicXmlReadError, match="octets"):
        decode_musicxml(archive, max_bytes=size - 1)


def test_une_archive_abimee_ou_chiffree_est_refusee(short_part_xml: str) -> None:
    archive = build_mxl(short_part_xml, container=False)
    data = archive.index(b"partie.musicxml") + len("partie.musicxml")
    damaged = archive[:data] + b"\xff" * 64 + archive[data + 64 :]
    # bit 0 des indicateurs de l'entrée, dans l'en-tête local et dans le répertoire central
    encrypted = bytearray(archive)
    encrypted[6] |= 1
    encrypted[archive.index(b"PK\x01\x02") + 8] |= 1

    for unreadable in (damaged, bytes(encrypted)):
        with pytest.raises(MusicXmlReadError):
            decode_musicxml(unreadable)
