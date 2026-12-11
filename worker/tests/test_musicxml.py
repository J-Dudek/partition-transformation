from pipeline.musicxml import export_score, measures_in, parse_score
from tests.builders import build_score_xml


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
