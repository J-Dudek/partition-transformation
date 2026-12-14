import dataclasses
from xml.etree import ElementTree

import pytest
from music21 import clef, meter, note, stream

from pipeline.config import PipelineConfig
from pipeline.errors import ValidationError
from pipeline.musicxml import (
    append,
    export_score,
    measures_in,
    notes_in,
    parse_score,
    text_expressions,
)
from pipeline.validate import Issue, Severity, validate
from tests.builders import build_score_xml, with_octave_shifts


def _codes(issues: tuple[Issue, ...]) -> list[str]:
    return [issue.code for issue in issues]


def test_une_partie_correcte_ne_signale_rien(short_part_xml: str, config: PipelineConfig) -> None:
    report = validate([short_part_xml], config=config)
    assert report.issues == ()
    assert not report.needs_review
    assert report.part_count == 1
    assert report.measure_count == 8
    assert report.note_count == 8 * 5


def test_une_seule_partition_est_rendue_sans_reecriture(
    short_part_xml: str, config: PipelineConfig
) -> None:
    assert validate([short_part_xml], config=config).musicxml == short_part_xml


def test_une_mesure_incomplete_est_signalee(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=8, broken_measures=[4])
    report = validate([xml], config=config)
    assert _codes(report.issues) == ["duree-mesure"]
    issue = report.issues[0]
    assert issue.severity is Severity.WARNING
    assert issue.measure == 4
    assert issue.part == "Trompette Sib 1"
    assert "Mesure 4" in issue.message
    assert "4/4" in issue.message
    assert not report.needs_review


def test_une_premiere_mesure_trop_longue_est_signalee(config: PipelineConfig) -> None:
    # son chiffrage est dans la mesure elle-même
    report = validate([build_score_xml(overfull_measures=[1])], config=config)
    assert [(issue.code, issue.measure) for issue in report.issues] == [("duree-mesure", 1)]


def test_une_mesure_qui_change_de_chiffrage_se_mesure_au_nouveau(config: PipelineConfig) -> None:
    part = stream.Part()
    part.partName = "Trompette Sib 1"
    for number, signature in enumerate(("4/4", None, "3/4", None, "3/4"), start=1):
        measure = stream.Measure(number=number)
        if number == 1:
            append(measure, clef.TrebleClef())
        if signature:
            append(measure, meter.TimeSignature(signature))
        for _ in range(4 if number <= 2 else 3):
            append(measure, note.Note("C5", quarterLength=1.0))
        append(part, measure)
    score = stream.Score([part])

    report = validate([export_score(score)], config=config)

    assert report.issues == ()


def test_une_mesure_trop_pleine_est_signalee(config: PipelineConfig) -> None:
    report = validate([build_score_xml(measures=8, overfull_measures=[3])], config=config)
    assert [(issue.code, issue.measure) for issue in report.issues] == [("duree-mesure", 3)]


def test_l_anacrouse_et_la_derniere_mesure_courte_sont_admises(config: PipelineConfig) -> None:
    report = validate([build_score_xml(measures=8, broken_measures=[1, 8])], config=config)
    assert report.issues == ()


def test_trop_de_mesures_fausses_demandent_une_relecture(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=8, broken_measures=[2, 3, 4, 5, 6])
    report = validate([xml], config=config)
    assert "trop-de-mesures-fausses" in _codes(report.issues)
    assert report.needs_review


def test_le_seuil_de_mesures_fausses_vient_de_la_configuration(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=8, broken_measures=[4])
    strict = dataclasses.replace(config, max_invalid_measure_ratio=0.1)
    assert validate([xml], config=strict).needs_review


def test_un_chiffrage_absent_est_signale(config: PipelineConfig) -> None:
    report = validate([build_score_xml(time_signature=None)], config=config)
    assert "chiffrage-absent" in _codes(report.issues)


def test_une_cle_absente_est_signalee(config: PipelineConfig) -> None:
    report = validate([build_score_xml(with_clef=False)], config=config)
    assert "cle-absente" in _codes(report.issues)


def test_une_note_hors_tessiture_est_signalee(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=2, pattern=(("C5", 1.0), ("C9", 1.0)))
    report = validate([xml], config=config)
    assert [(issue.code, issue.measure) for issue in report.issues] == [
        ("note-improbable", 1),
        ("note-improbable", 2),
    ]


def _pitches(musicxml: str) -> list[str]:
    return [n.nameWithOctave for n in notes_in(parse_score(musicxml)) if isinstance(n, note.Note)]


def test_une_indication_d_octave_jamais_refermee_est_ignoree(config: PipelineConfig) -> None:
    # Audiveris lit le numéro de mesure « 8 » imprimé au-dessus de la portée comme un « 8va »
    # qu'il ne referme jamais : toute la suite serait gravée une octave trop bas.
    original = build_score_xml(measures=8)
    report = validate([with_octave_shifts(original, {5: "down"})], config=config)

    assert "octave-shift" not in report.musicxml
    assert _pitches(report.musicxml) == _pitches(original)  # hauteurs imprimées, inchangées
    [issue] = report.issues
    assert (issue.severity, issue.code, issue.measure, issue.part) == (
        Severity.WARNING,
        "octave-incomplete",
        5,
        "Trompette Sib 1",
    )
    assert "Mesure 5" in issue.message
    assert not report.needs_review


def test_une_fin_d_octave_sans_debut_est_ignoree(config: PipelineConfig) -> None:
    xml = with_octave_shifts(build_score_xml(measures=8), {3: "continue", 4: "stop"})
    report = validate([xml], config=config)
    assert "octave-shift" not in report.musicxml
    assert [(issue.code, issue.measure) for issue in report.issues] == [
        ("octave-incomplete", 3),
        ("octave-incomplete", 4),
    ]


def test_une_indication_d_octave_refermee_est_gardee(config: PipelineConfig) -> None:
    xml = with_octave_shifts(build_score_xml(measures=8), {3: "down", 4: "continue", 5: "stop"})
    report = validate([xml], config=config)
    assert report.musicxml == xml
    assert report.issues == ()


def test_une_indication_d_octave_relancee_sans_fin_est_ignoree(config: PipelineConfig) -> None:
    xml = with_octave_shifts(build_score_xml(measures=8), {2: "up", 6: "down", 7: "stop"})
    report = validate([xml], config=config)
    assert report.musicxml.count("<octave-shift") == 2
    assert [(issue.code, issue.measure) for issue in report.issues] == [("octave-incomplete", 2)]


def _texts(musicxml: str) -> list[str]:
    return [str(text.content) for text in text_expressions(parse_score(musicxml))]


def test_les_textes_sans_lettre_lus_au_dessus_de_la_portee_sont_retires(
    config: PipelineConfig,
) -> None:
    # numéros de mesure et débris de tirets lus par l'OCR : « 10 », « 322 33 », « ____> »
    words = {2: "10", 3: "rit.", 4: "322 33", 5: "____>", 6: "Solo", 7: "« 31"}
    report = validate([build_score_xml(measures=8, words=words)], config=config)
    assert _texts(report.musicxml) == ["rit.", "Solo"]
    assert report.issues == ()


def test_les_reperes_de_repetition_sont_gardes(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=8, rehearsal_marks={2: "14", 6: "A"})
    report = validate([xml], config=config)
    root = ElementTree.fromstring(report.musicxml)
    assert [mark.text for mark in root.iter("rehearsal")] == ["14", "A"]


def test_des_paroles_isolees_dans_une_partie_instrumentale_sont_retirees(
    config: PipelineConfig,
) -> None:
    # nuance « ff » lue comme la parole « ﬂ. » sous la mesure
    report = validate([build_score_xml(measures=8, lyrics={3: "ﬂ."})], config=config)
    assert "<lyric" not in report.musicxml
    assert [(issue.code, issue.measure) for issue in report.issues] == [("paroles-isolees", 3)]
    assert report.issues[0].severity is Severity.WARNING
    assert "« ﬂ. »" in report.issues[0].message


def test_les_paroles_d_une_partie_chantee_sont_gardees(config: PipelineConfig) -> None:
    syllables = {number: f"la{number}" for number in range(1, 9)}
    xml = build_score_xml(measures=8, pattern=(("C5", 4.0),), lyrics=syllables)
    report = validate([xml], config=config)
    assert report.musicxml.count("<lyric") == 8
    assert report.issues == ()


def test_les_mouvements_sont_fusionnes_bout_a_bout(config: PipelineConfig) -> None:
    first = build_score_xml(measures=3)
    second = build_score_xml(measures=2, pattern=(("G4", 1.0),))
    report = validate([first, second], config=config)
    assert report.measure_count == 5
    measures = measures_in(parse_score(report.musicxml).parts[0])
    assert [measure.number for measure in measures] == [1, 2, 3, 4, 5]
    fourth = [n for n in notes_in(measures[3]) if isinstance(n, note.Note)]
    assert [n.nameWithOctave for n in fourth] == ["G4"] * 4


def test_des_mouvements_aux_parties_differentes_demandent_une_relecture(
    config: PipelineConfig,
) -> None:
    solo = build_score_xml(measures=2)
    duo = build_score_xml(measures=2, part_names=("Trompette Sib 1", "Trompette Sib 2"))
    report = validate([solo, duo], config=config)
    assert "parties-incoherentes" in _codes(report.issues)
    assert report.needs_review


def test_un_document_illisible_est_refuse(config: PipelineConfig) -> None:
    with pytest.raises(ValidationError, match="illisible"):
        validate(["<score-partwise><oups"], config=config)


def test_une_partition_sans_note_est_refusee(config: PipelineConfig) -> None:
    xml = build_score_xml(pattern=(("r", 4.0),))
    with pytest.raises(ValidationError, match="Aucune note"):
        validate([xml], config=config)


def test_sans_document_il_n_y_a_rien_a_controler(config: PipelineConfig) -> None:
    with pytest.raises(ValidationError, match="Aucune note"):
        validate([], config=config)


def test_une_partie_coupee_en_deux_par_la_reconnaissance_est_reunie(
    config: PipelineConfig,
) -> None:
    # Nom complet au premier système, abréviation ensuite : Audiveris en fait deux parties
    # qui se relaient, chacune muette quand l'autre joue.
    xml = build_score_xml(
        measures=8,
        part_names=("Trompette 2", "Tpt"),
        silent_measures={"Trompette 2": [5, 6, 7, 8], "Tpt": [1, 2, 3, 4]},
    )
    report = validate([xml], config=config)

    assert report.part_count == 1
    assert report.measure_count == 8
    assert report.note_count == 8 * 5
    assert report.issues == ()
    parts = list(parse_score(report.musicxml).parts)
    assert [part.partName for part in parts] == ["Trompette 2"]
    assert all(notes_in(measure) for measure in measures_in(parts[0]))


def test_des_parties_qui_jouent_ensemble_restent_distinctes(config: PipelineConfig) -> None:
    xml = build_score_xml(
        measures=8,
        part_names=("Trompette 1", "Trompette 2"),
        silent_measures={"Trompette 1": [5, 6], "Trompette 2": [1, 2]},
    )
    report = validate([xml], config=config)
    assert report.part_count == 2
    assert report.musicxml == xml


def test_des_parties_entierement_muettes_ensemble_sont_reunies(config: PipelineConfig) -> None:
    # Mesure 3 muette des deux côtés (pause générale) : celle de la première partie est gardée.
    xml = build_score_xml(
        measures=6,
        part_names=("Cor en Fa", "Cor"),
        silent_measures={"Cor en Fa": [3, 4, 5, 6], "Cor": [1, 2, 3]},
    )
    report = validate([xml], config=config)
    assert report.part_count == 1
    assert report.measure_count == 6
    assert report.note_count == 5 * 5
