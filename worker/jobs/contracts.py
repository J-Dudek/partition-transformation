"""Contrats d'échange avec l'API, versionnés dans `contracts/` à la racine du dépôt.

- `instruments.json` : catalogue d'instruments, dont la source est `pipeline.instruments` ;
  l'API le sert à l'interface et valide les dépôts avec. À régénérer après toute modification :
  `uv run python -m jobs.contracts ../contracts`.
- `engraving.json` : bornes des réglages de mise en page et options de Verovio, dont la source
  est `pipeline.config` et `pipeline.layout` ; l'API valide les demandes de regravure avec et
  le sert à l'interface, qui prévisualise la gravure avec les mêmes options. À régénérer de même.
- `job-result.example.json` : exemple de la colonne `processing_job.result` écrite par
  `jobs.model.describe_result` ; les tests des deux côtés le vérifient.
"""

import json
import sys
from pathlib import Path

from jobs.model import JsonObject
from pipeline.config import DEFAULT_CONFIG, Orientation, PipelineConfig
from pipeline.instruments import INSTRUMENTS
from pipeline.layout import STAFF_MM_PER_UNIT, PageGeometry, verovio_options

INSTRUMENTS_FILE = "instruments.json"
ENGRAVING_FILE = "engraving.json"
JOB_RESULT_EXAMPLE = "job-result.example.json"


def instrument_catalogue() -> list[JsonObject]:
    return [
        {
            "key": instrument.key,
            "name": instrument.name,
            "tonality": instrument.tonality,
            "transposable": instrument.pitched,
        }
        for instrument in INSTRUMENTS
    ]


def engraving_rules(config: PipelineConfig = DEFAULT_CONFIG) -> JsonObject:
    """Bornes des réglages laissés au musicien et options de Verovio par sens de page."""
    return {
        "staff_height_mm": {
            "min": config.manual_min_staff_height_mm,
            "max": config.manual_max_staff_height_mm,
        },
        "system_spacing": {
            "min": 0,
            "max": config.max_system_spacing,
            "default": config.default_system_spacing,
        },
        "measures_per_system": {"min": 1, "max": config.max_measures_per_system},
        "single_page": {
            "staff_height_mm": {
                "min": config.single_page_min_staff_height_mm,
                "max": config.max_staff_height_mm,
            },
            "precision_mm": config.layout_precision_mm,
            "size_tolerance": config.single_page_size_tolerance,
            "spacings": [
                dict(spacing.verovio_options()) for spacing in config.single_page_spacings
            ],
        },
        "staff_mm_per_unit": STAFF_MM_PER_UNIT,
        "verovio": {
            orientation.value: dict(
                verovio_options(
                    PageGeometry.from_config(config.oriented(orientation)), config=config
                )
            )
            for orientation in Orientation
        },
    }


def write_contracts(directory: Path) -> None:
    for name, content in (
        (INSTRUMENTS_FILE, instrument_catalogue()),
        (ENGRAVING_FILE, engraving_rules()),
    ):
        text = json.dumps(content, ensure_ascii=False, indent=2)
        (directory / name).write_text(f"{text}\n", encoding="utf-8")


if __name__ == "__main__":
    write_contracts(Path(sys.argv[1]))
