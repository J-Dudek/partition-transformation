"""Reconnaissance réelle par Audiveris : `uv run pytest -m integration` (conteneur requis).

    docker build -f docker/worker.Dockerfile --target test -t partition-worker:test .
    docker run --rm partition-worker:test

La commande Audiveris est lue dans `AUDIVERIS_COMMAND` (voir `conftest.py`).
"""

from pathlib import Path

import numpy as np
import pytest

from pipeline.config import PipelineConfig
from pipeline.ingest import ingest
from pipeline.layout import layout
from pipeline.musicxml import notes_in, parse_score
from pipeline.omr import recognize
from pipeline.preprocess import preprocess
from pipeline.process import ProcessRequest, process
from pipeline.render_pdf import PageHeader, render_pdf
from pipeline.validate import validate
from tests.builders import build_score_xml, encode_image, engraved_page, photograph

pytestmark = pytest.mark.integration

PATTERN = (("C5", 1.0), ("E5", 0.5), ("D5", 0.5), ("G5", 2.0))


def _note_count(musicxml: str) -> int:
    return len(notes_in(parse_score(musicxml)))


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

    result = process(
        ProcessRequest(data=printed.data, filename="scan.pdf"),
        workdir=tmp_path,
        config=audiveris_config,
    )

    assert result.metadata.title == "Marche de la Fanfare"
    assert result.metadata.part_label == "Trompette Sib 2"
    assert not result.needs_review
    assert _note_count(result.musicxml) == _note_count(original)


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

    result = process(ProcessRequest(data=jpeg), workdir=tmp_path, config=audiveris_config)

    assert _note_count(result.musicxml) >= 0.95 * _note_count(original)
