from xml.etree import ElementTree

from music21 import clef, meter

from pipeline.musicxml import elements_in, measures_in, parse_score
from pipeline.split import DetectedPart, Excerpt, split
from tests.builders import SheetSpec, build_part_set_xml, build_score_xml

TITLE = "BAD MARCH"
CONDUCTOR = ("Trompette Sib 1", "Trombone")


def _start(label: str, measures: int = 4) -> SheetSpec:
    """Première page d'une partie : titre du morceau et nom de la partie."""
    return SheetSpec(title=TITLE, label=label, measures=measures)


def _measure_count(excerpt: Excerpt) -> int:
    return sum(
        len(ElementTree.fromstring(document).findall("part/measure"))
        for document in excerpt.movements
    )


def _texts(document: str) -> list[tuple[str | None, str | None]]:
    root = ElementTree.fromstring(document)
    return [(credit.get("page"), credit.findtext("credit-words")) for credit in root.iter("credit")]


def _whole(*movements: str, sheets: int) -> tuple[DetectedPart, ...]:
    return (DetectedPart((Excerpt(movements, tuple(range(sheets))),)),)


def test_une_partie_seule_n_est_pas_decoupee() -> None:
    document = build_part_set_xml([_start("Clarinet 1"), SheetSpec(label="Clarinet 1 - 2")])
    assert split([document]) == _whole(document, sheets=2)


def test_sans_texte_sur_les_pages_rien_n_est_decoupe() -> None:
    document = build_part_set_xml([SheetSpec(), SheetSpec()])
    assert split([document]) == _whole(document, sheets=2)


def test_chaque_partie_titree_est_separee() -> None:
    document = build_part_set_xml(
        [
            _start("Clarinet 1", measures=5),
            SheetSpec(label="Clarinet 1 - 2", measures=3),  # suite de la première partie
            _start("Clarinet 2"),
            _start("Trumpet in Bb 1", measures=2),
        ]
    )
    parts = split([document])
    assert [len(part.copies) for part in parts] == [1, 1, 1]
    assert [_measure_count(part.copies[0]) for part in parts] == [8, 4, 2]


def test_chaque_partie_garde_les_textes_de_ses_pages_renumerotees() -> None:
    document = build_part_set_xml(
        [_start("Clarinet 1"), SheetSpec(label="Clarinet 1 - 2"), _start("Clarinet 2")]
    )
    first, second = (part.copies[0].movements[0] for part in split([document]))
    assert _texts(first) == [
        ("1", TITLE),
        ("1", "Clarinet 1"),
        ("1", "1"),
        ("2", "Clarinet 1 - 2"),
        ("2", "2"),
    ]
    assert _texts(second) == [("1", TITLE), ("1", "Clarinet 2"), ("1", "3")]


def test_les_mesures_d_une_partie_sont_renumerotees_depuis_un() -> None:
    document = build_part_set_xml([_start("Clarinet 1", measures=3), _start("Clarinet 2")])
    second = ElementTree.fromstring(split([document])[1].copies[0].movements[0])
    measures = second.findall("part/measure")
    assert [measure.get("number") for measure in measures] == ["1", "2", "3", "4"]
    assert measures[0].find("print[@new-page='yes']") is None


def test_une_partie_reprend_cle_armure_et_chiffrage_de_la_precedente() -> None:
    document = build_part_set_xml(
        [_start("Clarinet 1"), _start("Clarinet 2")], reprint_attributes=False
    )
    second = split([document])[1].copies[0].movements[0]
    measures = measures_in(parse_score(second).parts[0])
    assert elements_in(measures[0], clef.TrebleClef)
    assert [
        signature.ratioString for signature in elements_in(measures[0], meter.TimeSignature)
    ] == ["4/4"]
    # les durées restent justes : la division de la noire a suivi
    assert [measure.highestTime for measure in measures] == [4.0] * 4


def test_les_exemplaires_d_une_meme_partie_sont_regroupes() -> None:
    document = build_part_set_xml(
        [_start("Clarinet 1"), _start("Clarinet 1"), _start("Clarinet 2"), _start("Clarinet 2")]
    )
    parts = split([document])
    assert [len(part.copies) for part in parts] == [2, 2]
    assert [_texts(copy.movements[0])[1] for copy in parts[1].copies] == [
        ("1", "Clarinet 2"),
        ("1", "Clarinet 2"),
    ]


def test_un_titre_mal_lu_reste_le_titre_du_morceau() -> None:
    document = build_part_set_xml(
        [_start("Clarinet 1"), SheetSpec(title="BAD MARCN", label="Clarinet 1")]
    )
    assert [len(part.copies) for part in split([document])] == [2]


def test_un_autre_nom_de_partie_sans_titre_commence_une_partie() -> None:
    document = build_part_set_xml([_start("Clarinet 1"), SheetSpec(label="Clarinet 2")])
    assert len(split([document])) == 2


def test_un_rappel_du_titre_en_petit_ne_commence_pas_de_partie() -> None:
    document = build_part_set_xml([_start("Clarinet 1"), SheetSpec(title=TITLE, title_size=9.0)])
    assert split([document]) == _whole(document, sheets=2)


def test_une_partie_peut_continuer_dans_le_mouvement_suivant() -> None:
    first = build_part_set_xml([_start("Clarinet 1"), _start("Clarinet 2")])
    second = build_part_set_xml([SheetSpec(measures=2), _start("Trumpet in Bb 1")])
    parts = split([first, second])
    assert [len(part.copies[0].movements) for part in parts] == [1, 2, 1]
    assert [_measure_count(part.copies[0]) for part in parts] == [4, 6, 4]
    # feuilles comptées d'un mouvement à l'autre, dans l'ordre de la reconnaissance
    assert [part.copies[0].sheets for part in parts] == [(0,), (1, 2), (3,)]


def test_chaque_exemplaire_connait_ses_feuilles() -> None:
    document = build_part_set_xml(
        [
            _start("Clarinet 1"),
            _start("Clarinet 2"),
            SheetSpec(label="Clarinet 2 - 2"),
            _start("Clarinet 1"),
        ]
    )
    assert [[copy.sheets for copy in part.copies] for part in split([document])] == [
        [(0,), (3,)],
        [(1, 2)],
    ]


def _instruments(part: DetectedPart) -> list[list[str | None]]:
    """Noms des parties de chaque document de chaque exemplaire."""
    return [
        [name.text for name in ElementTree.fromstring(document).iter("part-name")]
        for copy in part.copies
        for document in copy.movements
    ]


def test_un_conducteur_donne_une_partie_par_instrument() -> None:
    document = build_score_xml(measures=4, part_names=CONDUCTOR)

    parts = split([document])

    assert [_instruments(part) for part in parts] == [[["Trompette Sib 1"]], [["Trombone"]]]
    for part in parts:
        (excerpt,) = part.copies
        root = ElementTree.fromstring(excerpt.movements[0])
        assert len(root.findall("part")) == 1
        assert len(root.findall("part/measure")) == 4
        assert excerpt.sheets == (0,)  # la page du conducteur, pour chaque instrument
    # rang de ses portées dans chaque système, pour la cadrer sur l'original
    assert [part.copies[0].part for part in parts] == [1, 2]


def test_des_portees_qui_se_relaient_restent_une_seule_partie() -> None:
    # une partie dont Audiveris a nommé le premier système en entier, les suivants en abrégé
    document = build_score_xml(
        measures=4,
        part_names=("Trompette 2", "Tpt"),
        silent_measures={"Trompette 2": [3, 4], "Tpt": [1, 2]},
    )
    assert split([document]) == _whole(document, sheets=1)


def test_un_instrument_muet_sur_ces_pages_ne_donne_pas_de_partie() -> None:
    document = build_score_xml(
        measures=4, part_names=(*CONDUCTOR, "Tuba"), silent_measures={"Tuba": [1, 2, 3, 4]}
    )
    parts = split([document])
    assert [_instruments(part) for part in parts] == [[["Trompette Sib 1"]], [["Trombone"]]]
    assert [part.copies[0].part for part in parts] == [1, 2]


def test_un_document_illisible_n_est_pas_decoupe() -> None:
    assert split(["<pas du MusicXML"]) == _whole("<pas du MusicXML", sheets=0)
