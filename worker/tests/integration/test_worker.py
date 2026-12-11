"""Worker de bout en bout : job PostgreSQL → volume → pipeline → résultats.

Nécessite `TEST_DATABASE_URL`, et Audiveris pour la reconnaissance (voir `conftest.py`).
"""

from pathlib import Path

import numpy as np
import pytest

from jobs.main import make_runner
from jobs.postgres import PostgresJobQueue
from jobs.settings import WorkerSettings
from jobs.storage import Storage
from tests.builders import build_score_xml, encode_image, engraved_page
from tests.integration.support import AUDIVERIS_COMMAND, InsertJob, JobRow
from tests.pdf import read_pages

pytestmark = pytest.mark.integration


@pytest.fixture
def settings(schema_url: str, tmp_path: Path) -> WorkerSettings:
    return WorkerSettings(
        schema_url, tmp_path / "volume", "nas-1", audiveris_command=AUDIVERIS_COMMAND
    )


@pytest.fixture
def storage(settings: WorkerSettings) -> Storage:
    return Storage(settings.storage_root)


@pytest.mark.usefixtures("audiveris_config")
def test_un_depot_devient_une_partie_rangee_sur_le_volume(
    settings: WorkerSettings,
    queue: PostgresJobQueue,
    storage: Storage,
    insert_job: InsertJob,
    job_row: JobRow,
) -> None:
    storage.write("uploads/marche.png", encode_image(engraved_page(build_score_xml(measures=8))))
    job_id = insert_job(source_path="uploads/marche.png", target=None, octave_shift=0)

    assert make_runner(settings, queue).run_once()

    row = job_row(job_id)
    assert row["status"] == "SUCCEEDED", row["error_details"]
    assert row["result"]["metadata"]["title"] == "Marche"
    assert row["result"]["metadata"]["part_label"] == "Trompette Sib 2"
    for orientation, size_pt in (("portrait", (419.53, 595.28)), ("landscape", (595.28, 419.53))):
        pages = read_pages(storage.read(row[f"{orientation}_pdf_path"]))
        assert len(pages) == row["result"]["engravings"][orientation]["page_count"]
        assert (pages[0].width_pt, pages[0].height_pt) == pytest.approx(size_pt, abs=0.01)
        assert "Marche" in pages[0].text
        assert "Trompette Sib 2" in pages[0].text
    assert storage.read(row["musicxml_path"]).startswith(b"<?xml")


def test_une_image_sans_musique_echoue_avec_un_message_clair(
    settings: WorkerSettings,
    queue: PostgresJobQueue,
    storage: Storage,
    insert_job: InsertJob,
    job_row: JobRow,
) -> None:
    storage.write("uploads/blanc.png", encode_image(np.full((800, 600), 250, dtype=np.uint8)))
    job_id = insert_job(source_path="uploads/blanc.png")

    assert make_runner(settings, queue).run_once()

    row = job_row(job_id)
    assert row["status"] == "FAILED"
    assert row["error_message"].startswith("Aucune portée")
    assert row["finished_at"] is not None
