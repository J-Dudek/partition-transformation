"""Reconnaissance réelle par Audiveris : `uv run pytest -m integration` (conteneur requis).

    docker build -f docker/worker.Dockerfile --target test -t partition-worker:test .
    docker run --rm partition-worker:test

La commande Audiveris est lue dans `AUDIVERIS_COMMAND` (voir `conftest.py`).
"""

from pathlib import Path

import numpy as np
import pytest

from pipeline.config import Orientation, PipelineConfig
from pipeline.ingest import ingest
from pipeline.layout import layout
from pipeline.musicxml import notes_in, parse_score
from pipeline.omr import recognize
from pipeline.preprocess import preprocess
from pipeline.process import PartResult, ProcessRequest, process
from pipeline.render_pdf import PageHeader, render_pdf
from pipeline.validate import validate
from tests.builders import build_score_xml, encode_image, engraved_page, photograph
from tests.pdf import PrintedPart, part_sheets

pytestmark = pytest.mark.integration

PATTERN = (("C5", 1.0), ("E5", 0.5), ("D5", 0.5), ("G5", 2.0))
SECOND_PATTERN = (("A4", 1.0), ("C5", 1.0), ("B4", 2.0))


def _note_count(musicxml: str) -> int:
    return len(notes_in(parse_score(musicxml)))


def _assert_located(part: PartResult, measures: int) -> None:
    """Chaque mesure est cadrée sur l'original, dans l'ordre de lecture des pages."""
    boxes = part.measure_boxes
    assert [box.measure for box in boxes] == list(range(1, measures + 1))
    assert {box.page for box in boxes} == set(range(1, len(part.originals) + 1))
    for box in boxes:
        assert 0 <= box.x < box.x + box.width <= 1
        assert 0 <= box.y < box.y + box.height <= 1
    reading = [(box.page, round(box.y, 2), box.x) for box in boxes]
    assert reading == sorted(reading)


def test_audiveris_reconnait_une_partie_gravee(
    tmp_path: Path, audiveris_config: PipelineConfig
) -> None:
    original = build_score_xml(measures=8, pattern=PATTERN)
    png = encode_image(engraved_page(original, audiveris_config))

    pages = preprocess(ingest(png).pages, config=audiveris_config).pages
    result = recognize(pages, workdir=tmp_path, config=audiveris_config)
    report = validate(result.movements, config=audiveris_config)

    assert _note_count(report.musicxml) == _note_count(original)
    assert report.issues == ()


def test_une_partie_imprimee_fait_l_aller_retour(
    tmp_path: Path, audiveris_config: PipelineConfig
) -> None:
    original = build_score_xml(measures=60, pattern=PATTERN, part_names=("Trompette Sib 2",))
    printed = render_pdf(
        layout(original, config=audiveris_config),
        PageHeader("Marche de la Fanfare", "Trompette Sib 2"),
        config=audiveris_config,
    )

    (part,) = process(
        ProcessRequest(data=printed.data, filename="scan.pdf"),
        workdir=tmp_path,
        config=audiveris_config,
    ).parts

    assert part.metadata.title == "Marche de la Fanfare"
    assert part.metadata.part_label == "Trompette Sib 2"
    assert not part.needs_review
    assert _note_count(part.musicxml) == _note_count(original)
    _assert_located(part, 60)


def test_une_photo_inclinee_et_ombree_est_reconnue(
    tmp_path: Path, audiveris_config: PipelineConfig
) -> None:
    original = build_score_xml(measures=12, pattern=PATTERN)
    photo = photograph(
        engraved_page(original, audiveris_config),
        angle_deg=2.5,
        shadow=0.45,
        noise_sigma=8.0,
        rng=np.random.default_rng(42),
    )
    jpeg = encode_image(photo, "JPEG", quality=85)

    (part,) = process(ProcessRequest(data=jpeg), workdir=tmp_path, config=audiveris_config).parts

    assert _note_count(part.musicxml) >= 0.95 * _note_count(original)


def test_un_jeu_de_parties_a_decouper_donne_une_partie_par_pupitre(
    tmp_path: Path, audiveris_config: PipelineConfig
) -> None:
    # comme les jeux d'éditeur : deux exemplaires de chaque partie par feuille A4
    landscape = audiveris_config.oriented(Orientation.LANDSCAPE)
    originals = {
        label: build_score_xml(
            measures=12, pattern=pattern, title=None, composer=None, part_names=(label,)
        )
        for label, pattern in (("Clarinet 1", PATTERN), ("Clarinet 2", SECOND_PATTERN))
    }
    printed = [
        PrintedPart(layout(original, config=landscape).pages[0], "BAD MARCH", label)
        for label, original in originals.items()
    ]
    pdf = part_sheets([[part, part] for part in printed])

    result = process(
        ProcessRequest(data=pdf, filename="parties.pdf"), workdir=tmp_path, config=audiveris_config
    )

    assert [part.metadata.part_label for part in result.parts] == [
        "Clarinette Sib 1",
        "Clarinette Sib 2",
    ]
    for part, original in zip(result.parts, originals.values(), strict=True):
        assert part.metadata.title == "BAD MARCH"
        assert _note_count(part.musicxml) == _note_count(original)
        assert len(part.originals) == 1  # la demi-feuille de l'exemplaire retenu
        _assert_located(part, 12)
