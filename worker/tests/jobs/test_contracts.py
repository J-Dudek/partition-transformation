import json
from pathlib import Path

from jobs.contracts import (
    ENGRAVING_FILE,
    INSTRUMENTS_FILE,
    engraving_rules,
    instrument_catalogue,
    write_contracts,
)
from pipeline.config import DEFAULT_CONFIG, Orientation
from pipeline.instruments import INSTRUMENTS
from pipeline.layout import STAFF_MM_PER_UNIT, PageGeometry, verovio_options
from tests.repository import CONTRACTS


def test_le_catalogue_partage_avec_l_api_est_a_jour() -> None:
    committed = json.loads((CONTRACTS / INSTRUMENTS_FILE).read_text(encoding="utf-8"))
    assert committed == instrument_catalogue(), (
        "contracts/instruments.json est périmé : uv run python -m jobs.contracts ../contracts"
    )


def test_le_catalogue_expose_cle_nom_tonalite_et_transposition() -> None:
    catalogue = instrument_catalogue()
    assert len(catalogue) == len(INSTRUMENTS)
    assert catalogue[0] == {
        "key": "piccolo",
        "name": "Piccolo",
        "tonality": "Ut",
        "transposable": True,
    }
    percussion = next(entry for entry in catalogue if entry["key"] == "percussions")
    assert percussion["transposable"] is False


def test_les_regles_de_gravure_partagees_sont_a_jour() -> None:
    committed = json.loads((CONTRACTS / ENGRAVING_FILE).read_text(encoding="utf-8"))
    assert committed == json.loads(json.dumps(engraving_rules())), (
        "contracts/engraving.json est périmé : uv run python -m jobs.contracts ../contracts"
    )


def test_les_regles_de_gravure_bornent_les_reglages_et_decrivent_verovio() -> None:
    rules = engraving_rules()
    assert rules["staff_height_mm"] == {"min": 5.0, "max": 9.6}
    assert rules["system_spacing"] == {"min": 0, "max": 24, "default": 4}
    assert rules["measures_per_system"] == {"min": 1, "max": 12}
    single_page = rules["single_page"]
    assert isinstance(single_page, dict)
    assert single_page["staff_height_mm"] == {"min": 3.6, "max": 9.0}
    assert single_page["spacings"] == [
        spacing.verovio_options() for spacing in DEFAULT_CONFIG.single_page_spacings
    ]
    assert rules["staff_mm_per_unit"] == STAFF_MM_PER_UNIT
    landscape = PageGeometry.from_config(DEFAULT_CONFIG.oriented(Orientation.LANDSCAPE))
    verovio = rules["verovio"]
    assert isinstance(verovio, dict)
    assert verovio["landscape"] == verovio_options(landscape)


def test_les_contrats_sont_ecrits_en_utf8_lisible(tmp_path: Path) -> None:
    write_contracts(tmp_path)
    text = (tmp_path / INSTRUMENTS_FILE).read_text(encoding="utf-8")
    assert '"Flûte"' in text
    assert text.endswith("\n")
    assert (tmp_path / ENGRAVING_FILE).read_text(encoding="utf-8").endswith("\n")
