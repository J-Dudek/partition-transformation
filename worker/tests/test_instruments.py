import pytest

from pipeline.instruments import INSTRUMENTS, find_instrument, get_instrument, parse_pupitre


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("Trompette Sib 2", "trompette-sib"),
        ("2e Trompette en Ut", "trompette-ut"),
        ("Tpt", "trompette-sib"),
        ("Clarinette", "clarinette-sib"),
        ("Clarinette Mib", "clarinette-mib"),
        ("Clarinette basse", "clarinette-basse"),
        ("Sax. Alto", "saxophone-alto"),
        ("Saxophone ténor", "saxophone-tenor"),
        ("Saxophone Baryton Mib", "saxophone-baryton"),
        ("Cornet", "cornet-sib"),
        ("Cor en Fa 3", "cor-fa"),
        ("Cor Mib", "cor-mib"),
        ("Trombone", "trombone"),
        ("Trombone Sib", "trombone-sib"),
        ("Baryton Sib", "baryton-sib"),
        ("Soubassophone", "soubassophone"),
        ("Flûte", "flute"),
        ("Petite flûte", "piccolo"),
        ("Lyre", "glockenspiel"),
        ("Grosse caisse", "percussions"),
        ("CAISSE CLAIRE", "percussions"),
    ],
)
def test_l_instrument_est_reconnu_dans_un_nom_de_partie(label: str, expected: str) -> None:
    instrument = find_instrument(label)
    assert instrument is not None
    assert instrument.key == expected


@pytest.mark.parametrize("label", ["Kazoo", "", "Partie 1"])
def test_un_nom_inconnu_ne_correspond_a_aucun_instrument(label: str) -> None:
    assert find_instrument(label) is None


def test_les_instruments_transpositeurs_ont_leur_tonalite() -> None:
    assert get_instrument("trompette-sib").tonality == "Sib"
    assert get_instrument("saxophone-alto").tonality == "Mib"
    assert get_instrument("cor-fa").tonality == "Fa"
    assert get_instrument("flute").tonality == "Ut"
    assert not get_instrument("percussions").pitched


def test_le_catalogue_a_des_cles_uniques() -> None:
    keys = [instrument.key for instrument in INSTRUMENTS]
    assert len(keys) == len(set(keys))


def test_une_cle_inconnue_est_refusee() -> None:
    with pytest.raises(KeyError):
        get_instrument("kazoo")


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("Trompette Sib 2", 2),
        ("2e Trompette", 2),
        ("1ère Clarinette", 1),
        ("1er Cornet", 1),
        ("Trompette II", 2),
        ("Cor en Fa 3", 3),
        ("Trompette Sib", None),
        ("", None),
    ],
)
def test_le_pupitre_est_lu_dans_le_nom_de_partie(label: str, expected: int | None) -> None:
    assert parse_pupitre(label) == expected
