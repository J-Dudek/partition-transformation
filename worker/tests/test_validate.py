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
    write_tree,
)
from pipeline.validate import Issue, Severity, validate
from tests.builders import Pattern, build_score_xml, with_octave_shifts, with_voices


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


# --- Croche dont le crochet a été lu comme une note ----------------------------------------

# Mesure 22 de la clarinette 2 de l'essai : la dernière croche, hampe en bas, lue comme un accord
# de noires avec un la en trop là où est son crochet (4,5 noires).
_FLAG_READ_AS_HEAD: Pattern = (("F5", 2.0), ("F5", 0.5), ("F5", 1.0), ("A4+F5↓", 1.0))
# Mesure 5 de la clarinette 1 : même erreur, et le demi-soupir final perdu (la durée tombe juste).
_FLAG_AND_LOST_REST: Pattern = (("r", 1.0), ("r", 0.5), ("B4+A5↓", 1.0), ("A5", 1.0), ("G5", 0.5))


def _measure(musicxml: str, number: int) -> list[str]:
    """Notes d'une mesure, en clair : hauteur (ou « r »), figure, « + » pour une note d'accord."""
    root = ElementTree.fromstring(musicxml)
    measure = next(m for m in root.iter("measure") if m.get("number") == str(number))
    return [
        ("+" if element.find("chord") is not None else "")
        + (
            f"{element.findtext('pitch/step')}{element.findtext('pitch/octave')}"
            if element.find("pitch") is not None
            else "r"
        )
        + f":{element.findtext('type')}"
        for element in measure.iterfind("note")
    ]


def test_une_croche_lue_comme_un_accord_de_noires_redevient_une_croche(
    config: PipelineConfig,
) -> None:
    xml = build_score_xml(measures=8, measure_patterns={3: _FLAG_READ_AS_HEAD})
    report = validate([xml], config=config)

    assert _measure(report.musicxml, 3) == ["F5:half", "F5:eighth", "F5:quarter", "F5:eighth"]
    [issue] = report.issues
    assert (issue.severity, issue.code, issue.measure) == (
        Severity.WARNING,
        "crochet-lu-comme-note",
        3,
    )
    assert "à vérifier" in issue.message
    durations = [
        n.quarterLength for n in measures_in(parse_score(report.musicxml).parts[0])[2].notes
    ]
    assert durations == [2.0, 0.5, 1.0, 0.5]


def test_la_mesure_reparee_est_signalee_si_un_silence_manque_encore(
    config: PipelineConfig,
) -> None:
    xml = build_score_xml(measures=8, measure_patterns={5: _FLAG_AND_LOST_REST})
    report = validate([xml], config=config)

    assert _measure(report.musicxml, 5) == [
        "r:quarter",
        "r:eighth",
        "A5:eighth",
        "A5:quarter",
        "G5:eighth",
    ]
    assert [(issue.code, issue.measure) for issue in report.issues] == [
        ("crochet-lu-comme-note", 5),
        ("duree-mesure", 5),
    ]
    assert "3,5 noires au lieu de 4 noires" in report.issues[1].message


def test_l_articulation_de_l_accord_reste_sur_la_croche(config: PipelineConfig) -> None:
    root = ElementTree.fromstring(
        build_score_xml(measures=8, measure_patterns={3: _FLAG_READ_AS_HEAD})
    )
    phantom = next(n for n in root.iter("note") if n.findtext("pitch/step") == "A")
    notations = ElementTree.SubElement(phantom, "notations")
    ElementTree.SubElement(ElementTree.SubElement(notations, "articulations"), "accent")

    report = validate([write_tree(root)], config=config)

    repaired = ElementTree.fromstring(report.musicxml)
    measure = next(m for m in repaired.iter("measure") if m.get("number") == "3")
    eighth = measure.findall("note")[-1]
    assert (eighth.findtext("pitch/step"), eighth.findtext("type")) == ("F", "eighth")
    assert eighth.find("notations/articulations/accent") is not None


def _tie(musicxml: str, measure: int, start: str) -> str:
    """Lie la note `start` de la mesure (hauteur, « + » pour une note d'accord) à la suivante."""
    root = ElementTree.fromstring(musicxml)
    notes = next(m for m in root.iter("measure") if m.get("number") == str(measure)).findall("note")
    index = _measure(musicxml, measure).index(start)
    for element, kind in ((notes[index], "start"), (notes[index + 1], "stop")):
        tie = ElementTree.Element("tie", type=kind)
        element.insert([child.tag for child in element].index("duration") + 1, tie)
        ElementTree.SubElement(ElementTree.SubElement(element, "notations"), "tied", type=kind)
    return write_tree(root)


def test_la_croche_liee_a_la_note_suivante_est_reparee(config: PipelineConfig) -> None:
    # mesure 5 de la clarinette 1 : la croche est liée à la noire qui suit
    xml = build_score_xml(measures=8, measure_patterns={5: _FLAG_AND_LOST_REST})
    report = validate([_tie(xml, 5, "+A5:quarter")], config=config)

    assert _measure(report.musicxml, 5)[2:] == ["A5:eighth", "A5:quarter", "G5:eighth"]
    measure = next(
        m for m in ElementTree.fromstring(report.musicxml).iter("measure") if m.get("number") == "5"
    )
    eighth = measure.findall("note")[2]
    assert eighth.find("tie") is not None
    assert eighth.find("notations/tied") is not None


def test_une_note_d_accord_liee_n_est_pas_un_crochet(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=8, measure_patterns={5: _FLAG_AND_LOST_REST})
    report = validate([_tie(xml, 5, "B4:quarter")], config=config)
    assert "+A5:quarter" in _measure(report.musicxml, 5)


def test_hampe_en_haut_le_crochet_est_la_note_du_dessus(config: PipelineConfig) -> None:
    pattern: Pattern = (("C5", 2.0), ("E4+C5↑", 1.0), ("E4", 1.5))
    report = validate([build_score_xml(measures=8, measure_patterns={2: pattern})], config=config)
    assert _measure(report.musicxml, 2) == ["C5:half", "E4:eighth", "E4:quarter"]


@pytest.mark.parametrize(
    "pattern",
    [
        (("F5", 2.0), ("D5+F5↓", 1.0), ("F5", 1.0)),  # une tierce : vrai accord
        (("F5", 2.0), ("F4+F5", 1.0), ("F5", 1.0)),  # hampe inconnue
        (("F5", 2.0), ("A4+F5↓", 2.0)),  # blanche : pas de crochet
    ],
)
def test_un_accord_qui_n_est_pas_un_crochet_est_garde(
    pattern: Pattern, config: PipelineConfig
) -> None:
    xml = build_score_xml(measures=8, measure_patterns={3: pattern})
    report = validate([xml], config=config)
    assert any(name.startswith("+") for name in _measure(report.musicxml, 3))
    assert "crochet-lu-comme-note" not in _codes(report.issues)


def test_les_accords_d_une_partie_a_plusieurs_voix_sont_gardes(config: PipelineConfig) -> None:
    chords = dict.fromkeys(range(1, 9), (("F5", 2.0), ("A4+F5↓", 1.0), ("F5", 1.0)))
    report = validate([build_score_xml(measures=8, measure_patterns=chords)], config=config)
    assert "crochet-lu-comme-note" not in _codes(report.issues)


def test_le_seuil_d_accords_vient_de_la_configuration(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=8, measure_patterns={3: _FLAG_READ_AS_HEAD})
    strict = dataclasses.replace(config, max_flag_chord_ratio=0.0)
    assert "crochet-lu-comme-note" not in _codes(validate([xml], config=strict).issues)


def test_la_voix_suivante_repart_du_debut_de_la_mesure(config: PipelineConfig) -> None:
    # une seconde voix après la croche réparée : son retour en arrière raccourcit d'autant
    xml = with_voices(build_score_xml(measures=8), 3, [_FLAG_READ_AS_HEAD, (("r", 4.0),)])
    report = validate([xml], config=config)

    # music21 ramène à 0 une voix qui partirait avant la mesure : le document lui-même est lu
    root = ElementTree.fromstring(report.musicxml)
    divisions = int(root.findtext(".//divisions") or "0")
    measure = next(m for m in root.iter("measure") if m.get("number") == "3")
    assert measure.findtext("backup/duration") == str(4 * divisions)
    assert "duree-mesure" not in _codes(report.issues)


def test_une_duree_impaire_fait_doubler_les_divisions(config: PipelineConfig) -> None:
    # une noire d'une seule division ne se coupe pas en deux sans changer d'unité
    pattern: Pattern = (("F5", 2.0), ("F5", 1.0), ("A4+F5↓", 1.0))
    xml = build_score_xml(measures=8, pattern=(("C5", 1.0),), measure_patterns={3: pattern})
    root = ElementTree.fromstring(xml)
    per_quarter = int(root.findtext(".//divisions") or "1")
    for element in root.iter():
        if element.tag in ("divisions", "duration") and element.text:
            element.text = str(int(element.text) // per_quarter)

    report = validate([write_tree(root)], config=config)

    assert _measure(report.musicxml, 3) == ["F5:half", "F5:quarter", "F5:eighth"]
    assert ElementTree.fromstring(report.musicxml).findtext(".//divisions") == "2"
    lengths = [n.quarterLength for n in measures_in(parse_score(report.musicxml).parts[0])[2].notes]
    assert lengths == [2.0, 1.0, 0.5]
    assert [(issue.code, issue.measure) for issue in report.issues] == [
        ("crochet-lu-comme-note", 3),
        ("duree-mesure", 3),
    ]


def test_le_musicxml_d_un_musicien_est_controle_sans_reparation(config: PipelineConfig) -> None:
    # le fichier corrigé fait foi : son accord et sa parole (« Hey! » crié) restent
    xml = build_score_xml(measures=8, measure_patterns={3: _FLAG_READ_AS_HEAD}, lyrics={5: "Hey!"})
    report = validate([xml], config=config, repair=False)
    assert report.musicxml == xml
    assert _codes(report.issues) == ["duree-mesure"]
