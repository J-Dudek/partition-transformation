from fractions import Fraction
from xml.etree import ElementTree

from music21 import clef, meter

from pipeline.collate import collate
from pipeline.config import PipelineConfig
from pipeline.musicxml import elements_in, measures_in, parse_score, write_tree
from pipeline.validate import Issue, ValidationReport, validate
from tests.builders import build_score_xml

OTHER_TUNE = (("A4", 1.0), ("B4", 1.0), ("C5", 1.0), ("D5", 1.0))


def _copy(xml: str, config: PipelineConfig) -> ValidationReport:
    """Un exemplaire de la partie, tel que `validate` l'a contrôlé."""
    return validate([xml], config=config)


def _codes(issues: tuple[Issue, ...]) -> list[str]:
    return [issue.code for issue in issues]


def _length(document: str, number: int) -> Fraction:
    measure = measures_in(parse_score(document).parts[0])[number - 1]
    return Fraction(measure.highestTime)


def test_un_seul_exemplaire_est_rendu_tel_quel(config: PipelineConfig) -> None:
    only = _copy(build_score_xml(broken_measures=[3]), config)
    assert collate([only], config=config) is only


def test_chaque_mesure_signalee_est_reprise_d_un_exemplaire_qui_l_a_bien_lue(
    config: PipelineConfig,
) -> None:
    base = _copy(build_score_xml(broken_measures=[3, 6]), config)
    other = _copy(build_score_xml(broken_measures=[5]), config)

    report = collate([base, other], config=config)

    assert _length(report.musicxml, 3) == 4
    assert _length(report.musicxml, 6) == 4
    assert _length(report.musicxml, 5) == 4  # bien lue dans la base : gardée
    assert _codes(report.issues) == ["exemplaires-combines"]
    issue = report.issues[0]
    assert issue.measure is None  # rien à corriger : ces mesures ne sont pas signalées en rouge
    assert issue.message == (
        "Mesures 3 et 6 reprises d'un autre exemplaire imprimé de la partie, où elles sont "
        "mieux lues."
    )


def test_une_mesure_reprise_seule_est_annoncee_au_singulier(config: PipelineConfig) -> None:
    report = collate(
        [
            _copy(build_score_xml(broken_measures=[4]), config),
            _copy(build_score_xml(broken_measures=[6]), config),
        ],
        config=config,
    )
    assert report.issues[0].message == (
        "Mesure 4 reprise d'un autre exemplaire imprimé de la partie, où elle est mieux lue."
    )


def test_le_premier_exemplaire_qui_a_bien_lu_la_mesure_la_donne(config: PipelineConfig) -> None:
    base = _copy(build_score_xml(broken_measures=[3]), config)
    also_wrong = _copy(build_score_xml(broken_measures=[3, 5]), config)
    right = _copy(build_score_xml(), config)

    report = collate([base, also_wrong, right], config=config)

    assert _length(report.musicxml, 3) == 4
    assert _codes(report.issues) == ["exemplaires-combines"]


def test_une_mesure_mal_lue_partout_reste_signalee(config: PipelineConfig) -> None:
    base = _copy(build_score_xml(broken_measures=[3]), config)
    report = collate([base, _copy(build_score_xml(broken_measures=[3]), config)], config=config)
    assert report is base


def test_la_mesure_reprise_garde_cle_armure_et_chiffrage_de_la_base(
    config: PipelineConfig,
) -> None:
    base = _copy(build_score_xml(overfull_measures=[1]), config)
    report = collate([base, _copy(build_score_xml(with_clef=False), config)], config=config)

    first = measures_in(parse_score(report.musicxml).parts[0])[0]
    assert _length(report.musicxml, 1) == 4
    assert elements_in(first, clef.Clef)
    assert elements_in(first, meter.TimeSignature)
    assert _codes(report.issues) == ["exemplaires-combines"]


def _with_slurs(xml: str, measures: tuple[int, ...]) -> str:
    """Lie les deux premières notes de chacune des mesures données."""
    root = ElementTree.fromstring(xml)
    for measure in root.iter("measure"):
        if int(measure.get("number", "0")) in measures:
            for kind, item in zip(("start", "stop"), measure.iter("note"), strict=False):
                ElementTree.SubElement(ElementTree.SubElement(item, "notations"), "slur", type=kind)
    return write_tree(root)


def _slurred_measures(document: str) -> list[int]:
    root = ElementTree.fromstring(document)
    return [
        int(measure.get("number", "0"))
        for measure in root.iter("measure")
        if measure.find("note/notations/slur") is not None
    ]


def test_les_liaisons_des_notes_remplacees_disparaissent_avec_elles(
    config: PipelineConfig,
) -> None:
    base = _copy(_with_slurs(build_score_xml(broken_measures=[3]), (3, 5)), config)
    assert _slurred_measures(base.musicxml) == [3, 5]

    report = collate([base, _copy(build_score_xml(), config)], config=config)

    assert _codes(report.issues) == ["exemplaires-combines"]
    assert _slurred_measures(report.musicxml) == [5]


def test_des_exemplaires_de_longueurs_differentes_ne_se_combinent_pas(
    config: PipelineConfig,
) -> None:
    base = _copy(build_score_xml(broken_measures=[3]), config)
    assert collate([base, _copy(build_score_xml(measures=9), config)], config=config) is base


def test_des_exemplaires_qui_ne_concordent_pas_ne_se_combinent_pas(
    config: PipelineConfig,
) -> None:
    # même longueur, mais pas la même musique : ce ne sont pas deux exemplaires alignés
    base = _copy(build_score_xml(broken_measures=[3]), config)
    other = _copy(build_score_xml(pattern=OTHER_TUNE), config)
    assert collate([base, other], config=config) is base


def test_des_exemplaires_de_plusieurs_parties_ne_se_combinent_pas(
    config: PipelineConfig,
) -> None:
    names = ("Trompette Sib 1", "Trompette Sib 2")
    base = _copy(build_score_xml(part_names=names, broken_measures=[3]), config)
    assert collate([base, _copy(build_score_xml(part_names=names), config)], config=config) is base


def test_le_resultat_combine_est_controle_de_nouveau(config: PipelineConfig) -> None:
    base = _copy(build_score_xml(broken_measures=[2, 3, 4, 5]), config)
    assert base.needs_review  # la moitié des mesures fausses

    report = collate([base, _copy(build_score_xml(), config)], config=config)

    assert not report.needs_review
    assert _codes(report.issues) == ["exemplaires-combines"]
    assert report.measure_count == 8
