"""File des traitements sur PostgreSQL : `FOR UPDATE SKIP LOCKED` et `LISTEN/NOTIFY`.

Le schéma appartient à l'API (migrations Flyway) ; le worker ne touche qu'à `processing_job`.
"""

import uuid
from collections.abc import Generator, Mapping
from contextlib import contextmanager
from typing import Final, LiteralString, Self

import psycopg
from psycopg.rows import DictRow, dict_row
from psycopg.types.json import Jsonb

from jobs.model import (
    CorrectJob,
    EngraveJob,
    EngravingSuccess,
    Job,
    JobSuccess,
    JsonObject,
    PartOutput,
    QueuedJob,
    Success,
    header_from_metadata,
    parse_layouts,
)
from jobs.queue import QueueUnavailableError
from jobs.storage import result_paths
from pipeline.config import Orientation
from pipeline.metadata import MetadataOverrides

CHANNEL: Final = "processing_job"
INTERRUPTED: Final = "Le traitement a été interrompu (redémarrage du worker ?)."

_CLAIM: Final = """
UPDATE processing_job
   SET status = 'RUNNING',
       attempts = attempts + 1,
       locked_by = %(worker)s,
       locked_until = now() + make_interval(secs => %(lease)s),
       started_at = now(),
       error_message = NULL,
       error_details = NULL
 WHERE id = (SELECT id
               FROM processing_job
              WHERE status = 'PENDING' AND run_after <= now()
              -- regravures et corrections d'abord (quelques secondes, le musicien attend),
              -- puis membres, puis essais sans compte
              ORDER BY kind = 'PROCESS', submitted_by IS NULL, created_at
              FOR UPDATE SKIP LOCKED
              LIMIT 1)
RETURNING id, kind, source_path, original_filename, title, composer, arranger, instrument,
          pupitre, target_instrument, octave_shift, attempts, max_attempts,
          layout, musicxml_path, result -> 'metadata' AS metadata
"""

_SUCCEED: Final = """
UPDATE processing_job
   SET status = 'SUCCEEDED', finished_at = now(), locked_by = NULL, locked_until = NULL,
       portrait_pdf_path = %(portrait_pdf)s, landscape_pdf_path = %(landscape_pdf)s,
       musicxml_path = %(musicxml)s, result = %(result)s,
       error_message = NULL, error_details = NULL
 WHERE id = %(id)s AND status = 'RUNNING' AND locked_by = %(worker)s
"""

# Partie suivante du fichier déposé : un traitement réussi de plus, avec la demande du dépôt. Un
# fichier traité de nouveau (migration) retrouve ses parties par leur identifiant.
_ADD_PART: Final = """
INSERT INTO processing_job
       (id, part_number, status, kind, source_path, original_filename, title, composer, arranger,
        instrument, pupitre, target_instrument, octave_shift, submitted_by, attempts,
        max_attempts, created_at, started_at, finished_at, portrait_pdf_path, landscape_pdf_path,
        musicxml_path, result)
SELECT %(part)s, %(number)s, 'SUCCEEDED', 'PROCESS', source_path, original_filename, title,
       composer, arranger, instrument, pupitre, target_instrument, octave_shift, submitted_by,
       attempts, max_attempts, created_at, started_at, finished_at, %(portrait_pdf)s,
       %(landscape_pdf)s, %(musicxml)s, %(result)s
  FROM processing_job
 WHERE id = %(id)s
ON CONFLICT (id) DO UPDATE
   SET portrait_pdf_path = EXCLUDED.portrait_pdf_path,
       landscape_pdf_path = EXCLUDED.landscape_pdf_path,
       musicxml_path = EXCLUDED.musicxml_path, result = EXCLUDED.result,
       finished_at = EXCLUDED.finished_at
"""

# Regravure ou correction : les clés données remplacent celles du résultat (gravures, et pour
# une correction le contrôle) ; finished_at reste celui du traitement (la conservation d'un essai
# sans compte ne repart pas).
_REVISED: Final = """
UPDATE processing_job
   SET status = 'SUCCEEDED', locked_by = NULL, locked_until = NULL,
       portrait_pdf_path = %(portrait_pdf)s, landscape_pdf_path = %(landscape_pdf)s,
       result = result || %(update)s,
       error_message = NULL, error_details = NULL
 WHERE id = %(id)s AND status = 'RUNNING' AND locked_by = %(worker)s
"""

# Une regravure ou une correction en échec définitif garde la partie précédente : le job
# redevient SUCCEEDED, avec le message d'erreur à afficher.
_FAIL: Final = """
WITH decision AS (
    SELECT id, (%(retry)s::float8 IS NOT NULL AND attempts < max_attempts) AS again
      FROM processing_job
     WHERE id = %(id)s AND status = 'RUNNING' AND locked_by = %(worker)s
)
UPDATE processing_job AS job
   SET status = CASE WHEN decision.again THEN 'PENDING'
                     WHEN job.kind <> 'PROCESS' THEN 'SUCCEEDED'
                     ELSE 'FAILED' END,
       run_after = CASE WHEN decision.again
                        THEN now() + make_interval(secs => %(retry)s::float8)
                        ELSE job.run_after END,
       finished_at = CASE WHEN job.kind <> 'PROCESS' THEN job.finished_at
                          WHEN decision.again THEN NULL
                          ELSE now() END,
       locked_by = NULL, locked_until = NULL,
       error_message = %(message)s, error_details = %(details)s
  FROM decision
 WHERE job.id = decision.id
"""

_RELEASE_ABANDONED: Final = """
UPDATE processing_job
   SET status = CASE WHEN attempts < max_attempts THEN 'PENDING'
                     WHEN kind <> 'PROCESS' THEN 'SUCCEEDED'
                     ELSE 'FAILED' END,
       finished_at = CASE WHEN kind <> 'PROCESS' THEN finished_at
                          WHEN attempts < max_attempts THEN NULL
                          ELSE now() END,
       locked_by = NULL, locked_until = NULL,
       error_message = %(message)s
 WHERE status = 'RUNNING' AND (locked_until < now() OR locked_by = %(worker)s)
"""


@contextmanager
def _unavailable_on_error() -> Generator[None]:
    """Toute erreur PostgreSQL rend la file indisponible : le service se reconnectera."""
    try:
        yield
    except psycopg.Error as error:
        raise QueueUnavailableError(str(error).strip()) from error


class PostgresJobQueue:
    def __init__(self, connection: psycopg.Connection[DictRow]) -> None:
        """`connection` doit être en autocommit : chaque requête est sa propre transaction."""
        self._connection = connection
        with _unavailable_on_error():
            connection.execute(f"LISTEN {CHANNEL}")

    @classmethod
    def connect(cls, conninfo: str) -> Self:
        with _unavailable_on_error():
            connection = psycopg.Connection[DictRow].connect(
                conninfo, autocommit=True, row_factory=dict_row
            )
        try:
            return cls(connection)
        except BaseException:
            connection.close()
            raise

    def close(self) -> None:
        self._connection.close()

    def claim(self, worker_id: str, lease_s: float) -> QueuedJob | None:
        row = self._execute(_CLAIM, worker=worker_id, lease=lease_s).fetchone()
        return _job(row) if row else None

    def succeed(self, job: QueuedJob, worker_id: str, success: Success) -> bool:
        lease = {"id": job.id, "worker": worker_id}
        if not isinstance(success, JobSuccess):
            update: JsonObject = (
                {"engravings": success.engravings}
                if isinstance(success, EngravingSuccess)
                else success.result_update
            )
            cursor = self._execute(
                _REVISED, **lease, **_pdfs(success.pdf_paths), update=Jsonb(update)
            )
            return cursor.rowcount == 1
        first, *others = success.parts
        with _unavailable_on_error(), self._connection.transaction():
            if self._execute(_SUCCEED, **lease, **_outputs(first)).rowcount != 1:
                return False
            for number, part in enumerate(others, start=2):
                self._execute(
                    _ADD_PART, id=job.id, part=part.job_id, number=number, **_outputs(part)
                )
        return True

    def fail(
        self,
        job: QueuedJob,
        worker_id: str,
        message: str,
        details: str,
        *,
        retry_in_s: float | None,
    ) -> bool:
        cursor = self._execute(
            _FAIL, id=job.id, worker=worker_id, retry=retry_in_s, message=message, details=details
        )
        return cursor.rowcount == 1

    def release_abandoned(self, worker_id: str) -> int:
        return self._execute(_RELEASE_ABANDONED, worker=worker_id, message=INTERRUPTED).rowcount

    def wait(self, timeout_s: float) -> None:
        with _unavailable_on_error():
            for _ in self._connection.notifies(timeout=timeout_s, stop_after=1):
                pass

    def _execute(self, query: LiteralString, **parameters: object) -> psycopg.Cursor[DictRow]:
        with _unavailable_on_error():
            return self._connection.execute(query, parameters)


def _pdfs(paths: Mapping[Orientation, str]) -> dict[str, object]:
    return {
        "portrait_pdf": paths[Orientation.PORTRAIT],
        "landscape_pdf": paths[Orientation.LANDSCAPE],
    }


def _outputs(part: PartOutput) -> dict[str, object]:
    return {**_pdfs(part.pdf_paths), "musicxml": part.musicxml_path, "result": Jsonb(part.result)}


def _job(row: DictRow) -> QueuedJob:
    job_id = uuid.UUID(str(row["id"]))
    if row["kind"] == "ENGRAVE":
        return EngraveJob(
            id=job_id,
            musicxml_path=str(row["musicxml_path"]),
            header=header_from_metadata(row["metadata"]),
            layouts=parse_layouts(row["layout"]),
            attempts=int(row["attempts"]),
            max_attempts=int(row["max_attempts"]),
        )
    if row["kind"] == "CORRECT":
        return CorrectJob(
            id=job_id,
            correction_path=result_paths(job_id).correction,
            header=header_from_metadata(row["metadata"]),
            layouts=parse_layouts(row["layout"]),
            attempts=int(row["attempts"]),
            max_attempts=int(row["max_attempts"]),
        )
    return Job(
        id=job_id,
        source_path=str(row["source_path"]),
        original_filename=row["original_filename"],
        overrides=MetadataOverrides(
            title=row["title"],
            composer=row["composer"],
            arranger=row["arranger"],
            instrument=row["instrument"],
            pupitre=row["pupitre"],
        ),
        target_instrument=row["target_instrument"],
        octave_shift=int(row["octave_shift"]),
        attempts=int(row["attempts"]),
        max_attempts=int(row["max_attempts"]),
    )
