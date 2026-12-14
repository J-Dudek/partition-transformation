"""File des traitements sur un vrai PostgreSQL : `uv run pytest -m integration`.

Nécessite `TEST_DATABASE_URL` (voir `conftest.py`) : chaque session crée un schéma jetable
portant les migrations Flyway de l'API, puis le supprime.
"""

import threading
import time
import uuid
from datetime import timedelta

import pytest
from psycopg.conninfo import make_conninfo

from jobs.model import (
    CorrectionSuccess,
    CorrectJob,
    EngraveJob,
    EngravingSuccess,
    Job,
    JobSuccess,
    PartOutput,
    QueuedJob,
    part_job_id,
)
from jobs.postgres import INTERRUPTED, PostgresJobQueue
from jobs.queue import QueueUnavailableError
from jobs.storage import result_paths
from pipeline.config import Orientation
from pipeline.layout import LayoutSettings
from pipeline.render_pdf import PageHeader
from tests.integration.support import TEST_DATABASE_URL, Database, InsertJob, JobRow

pytestmark = pytest.mark.integration

LEASE_S = 900.0


def _output(job_id: uuid.UUID, label: str = "Trompette Sib 2") -> PartOutput:
    folder = f"results/{job_id}"
    return PartOutput(
        job_id,
        {
            Orientation.PORTRAIT: f"{folder}/partie-portrait.pdf",
            Orientation.LANDSCAPE: f"{folder}/partie-landscape.pdf",
        },
        f"{folder}/partie.musicxml",
        {"needs_review": False, "metadata": {"part_label": label}},
    )


def _success(job_id: uuid.UUID, *labels: str) -> JobSuccess:
    """Une partie par libellé : la première dans le job, les suivantes dans leurs propres jobs."""
    return JobSuccess(
        tuple(
            _output(part_job_id(job_id, number), label)
            for number, label in enumerate(labels or ("Trompette Sib 2",), start=1)
        )
    )


SUCCESS = _success(uuid.UUID(int=0))


LAYOUT = {"portrait": {"staff_height_mm": 7.2, "system_spacing": None, "measures_per_system": 4}}
ENGRAVED = EngravingSuccess(
    {
        Orientation.PORTRAIT: "results/x/partie-portrait.pdf",
        Orientation.LANDSCAPE: "results/x/partie-landscape.pdf",
    },
    {"portrait": {"page_count": 4}, "landscape": {"page_count": 3}},
)


def _claim(queue: PostgresJobQueue, worker: str = "nas-1", lease_s: float = LEASE_S) -> QueuedJob:
    job = queue.claim(worker, lease_s)
    assert job is not None
    return job


def test_le_plus_ancien_job_est_reserve(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    insert_job(age_s=10)
    oldest = insert_job(age_s=60)

    job = _claim(queue)

    assert isinstance(job, Job)
    assert job.id == oldest
    assert job.source_path == f"uploads/{oldest}/marche.pdf"
    assert job.original_filename == "marche.pdf"
    assert job.overrides.title == "Marche"
    assert job.overrides.instrument == "trompette-sib"
    assert job.overrides.pupitre == 2
    assert job.target_instrument == "saxophone-alto"
    assert job.octave_shift == -1
    assert (job.attempts, job.max_attempts) == (1, 3)
    row = job_row(oldest)
    assert row["status"] == "RUNNING"
    assert row["locked_by"] == "nas-1"
    lease = row["locked_until"] - row["started_at"]
    assert lease == pytest.approx(timedelta(seconds=LEASE_S), abs=timedelta(seconds=5))


def test_les_depots_des_membres_passent_avant_les_essais_sans_compte(
    queue: PostgresJobQueue, insert_job: InsertJob
) -> None:
    trial = insert_job(age_s=60, trial=True)
    member = insert_job(age_s=10)

    assert _claim(queue).id == member
    assert _claim(queue).id == trial


def test_une_nouvelle_tentative_differee_n_est_pas_reservee(
    queue: PostgresJobQueue, insert_job: InsertJob
) -> None:
    insert_job(run_in_s=300)
    assert queue.claim("nas-1", LEASE_S) is None


def test_deux_workers_ne_reservent_jamais_le_meme_job(
    queue: PostgresJobQueue, schema_url: str, insert_job: InsertJob
) -> None:
    first, second = insert_job(age_s=20), insert_job(age_s=10)
    other = PostgresJobQueue.connect(schema_url)
    try:
        claimed = [queue.claim("nas-1", LEASE_S), other.claim("nas-2", LEASE_S)]
        claimed.append(queue.claim("nas-1", LEASE_S))
    finally:
        other.close()
    assert [job.id if job else None for job in claimed] == [first, second, None]


def test_un_succes_range_les_resultats(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job()
    success = _success(job_id)

    assert queue.succeed(_claim(queue), "nas-1", success)

    row, (part,) = job_row(job_id), success.parts
    assert row["status"] == "SUCCEEDED"
    assert row["part_number"] == 1
    assert row["portrait_pdf_path"] == part.pdf_paths[Orientation.PORTRAIT]
    assert row["landscape_pdf_path"] == part.pdf_paths[Orientation.LANDSCAPE]
    assert row["musicxml_path"] == part.musicxml_path
    assert row["result"] == part.result
    assert row["finished_at"] is not None
    assert row["locked_by"] is None


@pytest.mark.parametrize("trial", [False, True])
def test_chaque_partie_suivante_devient_un_traitement_reussi_du_meme_fichier(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow, trial: bool
) -> None:
    job_id = insert_job(trial=trial)
    success = _success(job_id, "Clarinette Sib 1", "Clarinette Sib 2", "Trompette Sib 1")

    assert queue.succeed(_claim(queue), "nas-1", success)

    first = job_row(job_id)
    for number, part in enumerate(success.parts[1:], start=2):
        row = job_row(part.job_id)
        assert (row["status"], row["kind"], row["part_number"]) == ("SUCCEEDED", "PROCESS", number)
        for column in (
            "source_path",
            "original_filename",
            "title",
            "instrument",
            "pupitre",
            "target_instrument",
            "octave_shift",
            "submitted_by",
            "created_at",
            "finished_at",
        ):
            assert row[column] == first[column], column
        assert row["public_token_hash"] is None  # un essai s'ouvre par le jeton de la 1re partie
        assert row["portrait_pdf_path"] == part.pdf_paths[Orientation.PORTRAIT]
        assert row["landscape_pdf_path"] == part.pdf_paths[Orientation.LANDSCAPE]
        assert row["musicxml_path"] == part.musicxml_path
        assert row["result"] == part.result


def test_un_bail_perdu_n_ajoute_aucune_partie(
    queue: PostgresJobQueue, insert_job: InsertJob, db: Database
) -> None:
    job_id = insert_job()
    success = _success(job_id, "Clarinette Sib 1", "Clarinette Sib 2")

    assert not queue.succeed(_claim(queue), "nas-2", success)

    second = success.parts[1].job_id
    assert db.execute("SELECT 1 FROM processing_job WHERE id = %s", (second,)).fetchone() is None


def test_un_fichier_retraite_met_a_jour_ses_parties_suivantes(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow, db: Database
) -> None:
    job_id = insert_job()
    assert queue.succeed(_claim(queue), "nas-1", _success(job_id, "Clarinette Sib 1", "Ancien"))
    db.execute("UPDATE processing_job SET status = 'PENDING' WHERE id = %s", (job_id,))
    success = _success(job_id, "Clarinette Sib 1", "Clarinette Sib 2")

    assert queue.succeed(_claim(queue), "nas-1", success)

    assert job_row(success.parts[1].job_id)["result"] == success.parts[1].result


def test_un_worker_qui_a_perdu_son_bail_n_ecrase_rien(
    queue: PostgresJobQueue, insert_job: InsertJob
) -> None:
    insert_job()
    job = _claim(queue)
    assert not queue.succeed(job, "nas-2", SUCCESS)
    assert not queue.fail(job, "nas-2", "erreur", "", retry_in_s=None)


def test_un_echec_retentable_remet_le_job_en_file_plus_tard(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job()

    assert queue.fail(_claim(queue), "nas-1", "Erreur interne", "Traceback…", retry_in_s=120)

    row = job_row(job_id)
    assert row["status"] == "PENDING"
    assert (row["error_message"], row["error_details"]) == ("Erreur interne", "Traceback…")
    assert queue.claim("nas-1", LEASE_S) is None  # pas avant deux minutes


@pytest.mark.parametrize(
    ("max_attempts", "retry_in_s"),
    [(3, None), (1, 60.0)],
    ids=["erreur-definitive", "tentatives-epuisees"],
)
def test_un_echec_definitif_termine_le_job(
    queue: PostgresJobQueue,
    insert_job: InsertJob,
    job_row: JobRow,
    max_attempts: int,
    retry_in_s: float | None,
) -> None:
    job_id = insert_job(max_attempts=max_attempts)

    assert queue.fail(_claim(queue), "nas-1", "Aucune musique.", "journal", retry_in_s=retry_in_s)

    row = job_row(job_id)
    assert row["status"] == "FAILED"
    assert row["finished_at"] is not None


def test_les_baux_expires_sont_liberes(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    again, exhausted = insert_job(age_s=20), insert_job(age_s=10, max_attempts=1)
    _claim(queue, "nas-2", lease_s=0.01)
    _claim(queue, "nas-2", lease_s=0.01)
    time.sleep(0.05)

    assert queue.release_abandoned("nas-1") == 2

    assert job_row(again)["status"] == "PENDING"
    assert job_row(again)["error_message"] == INTERRUPTED
    assert job_row(exhausted)["status"] == "FAILED"


def test_un_worker_redemarre_libere_ses_propres_jobs(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    own, other = insert_job(age_s=20), insert_job(age_s=10)
    _claim(queue, "nas-1")
    _claim(queue, "nas-2")

    assert queue.release_abandoned("nas-1") == 1

    assert job_row(own)["status"] == "PENDING"
    assert job_row(other)["status"] == "RUNNING"  # bail encore valide d'un autre worker


def test_un_nouveau_job_reveille_le_worker(queue: PostgresJobQueue, insert_job: InsertJob) -> None:
    timer = threading.Timer(0.2, insert_job)
    started = time.monotonic()
    timer.start()
    queue.wait(timeout_s=10)
    timer.join()
    assert time.monotonic() - started < 5


def test_l_attente_s_arrete_au_bout_du_delai(queue: PostgresJobQueue) -> None:
    started = time.monotonic()
    queue.wait(timeout_s=0.2)
    assert 0.15 < time.monotonic() - started < 3


def test_un_schema_absent_rend_la_file_indisponible(schema_url: str) -> None:
    assert TEST_DATABASE_URL is not None
    empty = make_conninfo(TEST_DATABASE_URL, options="-c search_path=schema_inexistant")
    queue = PostgresJobQueue.connect(empty)
    try:
        with pytest.raises(QueueUnavailableError):
            queue.claim("nas-1", LEASE_S)
    finally:
        queue.close()


def test_une_base_injoignable_rend_la_file_indisponible() -> None:
    with pytest.raises(QueueUnavailableError):
        PostgresJobQueue.connect("postgresql://personne@127.0.0.1:1/aucune?connect_timeout=1")


# --- Regravure ------------------------------------------------------------------------------


def test_une_regravure_passe_avant_les_autres_traitements(
    queue: PostgresJobQueue, insert_job: InsertJob
) -> None:
    insert_job(age_s=60)
    reengraving = insert_job(age_s=10, engrave=LAYOUT)
    assert _claim(queue).id == reengraving


def test_une_regravure_reservee_porte_ses_reglages_et_son_en_tete(
    queue: PostgresJobQueue, insert_job: InsertJob
) -> None:
    job_id = insert_job(engrave=LAYOUT)

    job = _claim(queue)

    assert isinstance(job, EngraveJob)
    assert job.id == job_id
    assert job.layouts == {Orientation.PORTRAIT: LayoutSettings(7.2, None, 4)}
    assert job.header == PageHeader("Marche", "Trompette Sib 2", "Anonyme")
    assert job.musicxml_path == f"results/{job_id}/partie.musicxml"


def test_une_regravure_reussie_ne_remplace_que_les_gravures(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job(engrave=LAYOUT)
    before = job_row(job_id)

    assert queue.succeed(_claim(queue), "nas-1", ENGRAVED)

    row = job_row(job_id)
    assert row["status"] == "SUCCEEDED"
    assert row["result"]["engravings"] == ENGRAVED.engravings
    assert row["result"]["metadata"] == before["result"]["metadata"]
    assert row["finished_at"] == before["finished_at"]  # le délai d'un essai ne repart pas
    assert row["locked_by"] is None


def test_une_regravure_en_echec_garde_la_gravure_precedente(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job(engrave=LAYOUT)
    before = job_row(job_id)

    assert queue.fail(_claim(queue), "nas-1", "Mise en page impossible.", "", retry_in_s=None)

    row = job_row(job_id)
    assert row["status"] == "SUCCEEDED"
    assert row["error_message"] == "Mise en page impossible."
    assert row["result"] == before["result"]
    assert row["finished_at"] == before["finished_at"]


def test_une_regravure_retentee_garde_sa_date_de_fin(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job(engrave=LAYOUT)
    before = job_row(job_id)

    assert queue.fail(_claim(queue), "nas-1", "Erreur interne", "", retry_in_s=60)

    row = job_row(job_id)
    assert row["status"] == "PENDING"
    assert row["finished_at"] == before["finished_at"]


def test_une_regravure_abandonnee_sans_tentative_restante_garde_la_gravure(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job(engrave=LAYOUT, max_attempts=1)
    before = job_row(job_id)
    _claim(queue, "nas-2", lease_s=0.01)
    time.sleep(0.05)

    assert queue.release_abandoned("nas-1") == 1

    row = job_row(job_id)
    assert (row["status"], row["error_message"]) == ("SUCCEEDED", INTERRUPTED)
    assert row["finished_at"] == before["finished_at"]


# --- Correction ----------------------------------------------------------------------------


CORRECTED = CorrectionSuccess(
    ENGRAVED.pdf_paths,
    {
        "issues": [],
        "needs_review": False,
        "engravings": ENGRAVED.engravings,
        "corrected": True,
    },
)


def test_une_correction_passe_avant_les_autres_traitements(
    queue: PostgresJobQueue, insert_job: InsertJob
) -> None:
    insert_job(age_s=60)
    correction = insert_job(age_s=10, correct=True)
    assert _claim(queue).id == correction


def test_une_correction_reservee_porte_son_fichier_ses_reglages_et_son_en_tete(
    queue: PostgresJobQueue, insert_job: InsertJob
) -> None:
    job_id = insert_job(correct=True, engrave=LAYOUT)

    job = _claim(queue)

    assert isinstance(job, CorrectJob)
    assert job.id == job_id
    assert job.correction_path == result_paths(job_id).correction
    assert job.layouts == {Orientation.PORTRAIT: LayoutSettings(7.2, None, 4)}
    assert job.header == PageHeader("Marche", "Trompette Sib 2", "Anonyme")


def test_une_correction_reussie_remplace_le_controle_et_les_gravures(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job(correct=True)
    before = job_row(job_id)

    assert queue.succeed(_claim(queue), "nas-1", CORRECTED)

    row = job_row(job_id)
    assert row["status"] == "SUCCEEDED"
    assert row["result"] == {**before["result"], **CORRECTED.result_update}
    assert row["musicxml_path"] == before["musicxml_path"]
    assert row["finished_at"] == before["finished_at"]


def test_une_correction_refusee_garde_la_partie_precedente(
    queue: PostgresJobQueue, insert_job: InsertJob, job_row: JobRow
) -> None:
    job_id = insert_job(correct=True)
    before = job_row(job_id)

    assert queue.fail(
        _claim(queue), "nas-1", "Ce fichier n'est pas un MusicXML.", "", retry_in_s=None
    )

    row = job_row(job_id)
    assert (row["status"], row["error_message"]) == (
        "SUCCEEDED",
        "Ce fichier n'est pas un MusicXML.",
    )
    assert row["result"] == before["result"]
    assert row["finished_at"] == before["finished_at"]
