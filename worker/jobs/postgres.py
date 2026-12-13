"""File des traitements sur PostgreSQL : `FOR UPDATE SKIP LOCKED` et `LISTEN/NOTIFY`.

Le schéma appartient à l'API (migrations Flyway) ; le worker ne touche qu'à `processing_job`.
"""

import uuid
from collections.abc import Generator
from contextlib import contextmanager
from typing import Final, LiteralString, Self

import psycopg
from psycopg.rows import DictRow, dict_row
from psycopg.types.json import Jsonb

from jobs.model import (
    EngraveJob,
    EngravingSuccess,
    Job,
    JobSuccess,
    QueuedJob,
    header_from_metadata,
    parse_layouts,
)
from jobs.queue import QueueUnavailableError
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
              -- regravures d'abord (quelques secondes, le musicien attend), puis membres,
              -- puis essais sans compte
              ORDER BY kind <> 'ENGRAVE', submitted_by IS NULL, created_at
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

# Regravure : seules les gravures du résultat changent ; finished_at reste celui du traitement
# (la conservation d'un essai sans compte ne repart pas).
_ENGRAVED: Final = """
UPDATE processing_job
   SET status = 'SUCCEEDED', locked_by = NULL, locked_until = NULL,
       portrait_pdf_path = %(portrait_pdf)s, landscape_pdf_path = %(landscape_pdf)s,
       result = jsonb_set(result, '{engravings}', %(engravings)s),
       error_message = NULL, error_details = NULL
 WHERE id = %(id)s AND status = 'RUNNING' AND locked_by = %(worker)s
"""

# Une regravure en échec définitif garde la gravure précédente : le job redevient SUCCEEDED,
# avec le message d'erreur à afficher.
_FAIL: Final = """
WITH decision AS (
    SELECT id, (%(retry)s::float8 IS NOT NULL AND attempts < max_attempts) AS again
      FROM processing_job
     WHERE id = %(id)s AND status = 'RUNNING' AND locked_by = %(worker)s
)
UPDATE processing_job AS job
   SET status = CASE WHEN decision.again THEN 'PENDING'
                     WHEN job.kind = 'ENGRAVE' THEN 'SUCCEEDED'
                     ELSE 'FAILED' END,
       run_after = CASE WHEN decision.again
                        THEN now() + make_interval(secs => %(retry)s::float8)
                        ELSE job.run_after END,
       finished_at = CASE WHEN job.kind = 'ENGRAVE' THEN job.finished_at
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
                     WHEN kind = 'ENGRAVE' THEN 'SUCCEEDED'
                     ELSE 'FAILED' END,
       finished_at = CASE WHEN kind = 'ENGRAVE' THEN finished_at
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

    def succeed(
        self, job: QueuedJob, worker_id: str, success: JobSuccess | EngravingSuccess
    ) -> bool:
        paths = {
            "id": job.id,
            "worker": worker_id,
            "portrait_pdf": success.pdf_paths[Orientation.PORTRAIT],
            "landscape_pdf": success.pdf_paths[Orientation.LANDSCAPE],
        }
        if isinstance(success, EngravingSuccess):
            cursor = self._execute(_ENGRAVED, **paths, engravings=Jsonb(success.engravings))
        else:
            cursor = self._execute(
                _SUCCEED, **paths, musicxml=success.musicxml_path, result=Jsonb(success.result)
            )
        return cursor.rowcount == 1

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


def _job(row: DictRow) -> QueuedJob:
    if row["kind"] == "ENGRAVE":
        return EngraveJob(
            id=uuid.UUID(str(row["id"])),
            musicxml_path=str(row["musicxml_path"]),
            header=header_from_metadata(row["metadata"]),
            layouts=parse_layouts(row["layout"]),
            attempts=int(row["attempts"]),
            max_attempts=int(row["max_attempts"]),
        )
    return Job(
        id=uuid.UUID(str(row["id"])),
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
