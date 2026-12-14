"""Fixtures des tests d'intégration : Audiveris réel et PostgreSQL réel.

Chaque fixture saute proprement (`skip`) si sa dépendance est absente :
- `AUDIVERIS_COMMAND` (par défaut `audiveris`) doit être exécutable ;
- `TEST_DATABASE_URL` doit désigner une base de test, jamais celle de production.
"""

import json
import os
import shutil
import uuid
from collections.abc import Generator
from dataclasses import replace
from pathlib import Path

import psycopg
import pytest
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import DictRow, dict_row
from psycopg.types.json import Jsonb

from jobs.contracts import JOB_RESULT_EXAMPLE
from jobs.model import Json
from jobs.postgres import PostgresJobQueue
from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from tests.integration.support import (
    AUDIVERIS_COMMAND,
    TEST_DATABASE_URL,
    Database,
    InsertJob,
    JobRow,
)
from tests.repository import CONTRACTS, MIGRATIONS

# --- Audiveris ---------------------------------------------------------------------------


@pytest.fixture
def audiveris_config() -> PipelineConfig:
    if shutil.which(AUDIVERIS_COMMAND[0]) is None:
        pytest.skip(f"Audiveris introuvable ({AUDIVERIS_COMMAND[0]}) : lancez dans le conteneur")
    return replace(DEFAULT_CONFIG, audiveris_command=AUDIVERIS_COMMAND)


# --- PostgreSQL --------------------------------------------------------------------------


def _migration_version(path: Path) -> int:
    return int(path.name.split("__")[0].removeprefix("V"))


@pytest.fixture(scope="session")
def schema_url() -> Generator[str]:
    """Schéma jetable portant les migrations Flyway de l'API, supprimé en fin de session."""
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL absent : base PostgreSQL de test requise")
    schema = sql.Identifier(f"test_{uuid.uuid4().hex[:12]}")
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
    url = make_conninfo(TEST_DATABASE_URL, options=f"-c search_path={schema.as_string()}")
    try:
        with psycopg.connect(url, autocommit=True) as connection:
            for migration in sorted(MIGRATIONS.glob("V*__*.sql"), key=_migration_version):
                connection.execute(migration.read_bytes())
        yield url
    finally:
        with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))


@pytest.fixture
def db(schema_url: str) -> Generator[Database]:
    with psycopg.Connection[DictRow].connect(
        schema_url, autocommit=True, row_factory=dict_row
    ) as connection:
        connection.execute("TRUNCATE processing_job, member CASCADE")
        yield connection


@pytest.fixture
def queue(schema_url: str, db: Database) -> Generator[PostgresJobQueue]:
    connected = PostgresJobQueue.connect(schema_url)
    yield connected
    connected.close()


@pytest.fixture
def submitter(db: Database) -> uuid.UUID:
    """Membre au nom duquel l'API dépose les jobs (``processing_job.submitted_by``)."""
    member_id = uuid.uuid4()
    db.execute(
        "INSERT INTO member (id, email, display_name, role) VALUES (%s, %s, 'Léa', 'MUSICIAN')",
        (member_id, f"{member_id}@fanfare.test"),
    )
    return member_id


@pytest.fixture
def insert_job(db: Database, submitter: uuid.UUID) -> InsertJob:
    """Dépose un job comme le fait l'API ; renvoie son identifiant.

    ``trial`` : essai sans compte, sans membre mais avec l'empreinte d'un jeton secret.
    ``engrave`` : regravure demandée avec ces réglages, d'une partie traitée il y a une heure.
    ``correct`` : MusicXML corrigé envoyé pour cette partie (réglages de ``engrave``, s'il y en a).
    """

    def insert(
        *,
        trial: bool = False,
        engrave: Json = None,
        correct: bool = False,
        source_path: str | None = None,
        age_s: float = 0.0,
        run_in_s: float = 0.0,
        max_attempts: int = 3,
        title: str | None = "Marche",
        instrument: str | None = "trompette-sib",
        pupitre: int | None = 2,
        target: str | None = "saxophone-alto",
        octave_shift: int = -1,
    ) -> uuid.UUID:
        job_id = uuid.uuid4()
        if engrave is not None or correct:
            folder = f"results/{job_id}"
            db.execute(
                """
                INSERT INTO processing_job
                    (id, source_path, submitted_by, max_attempts, created_at, kind, layout,
                     musicxml_path, portrait_pdf_path, landscape_pdf_path, result, finished_at)
                VALUES (%s, %s, %s, %s, now() - make_interval(secs => %s), %s, %s,
                        %s, %s, %s, %s, now() - interval '1 hour')
                """,
                (
                    job_id,
                    f"uploads/{job_id}/marche.pdf",
                    submitter,
                    max_attempts,
                    age_s,
                    "CORRECT" if correct else "ENGRAVE",
                    Jsonb(engrave),
                    f"{folder}/partie.musicxml",
                    f"{folder}/partie-portrait.pdf",
                    f"{folder}/partie-landscape.pdf",
                    Jsonb(json.loads((CONTRACTS / JOB_RESULT_EXAMPLE).read_text("utf-8"))),
                ),
            )
            return job_id
        db.execute(
            """
            INSERT INTO processing_job
                (id, source_path, original_filename, title, instrument, pupitre,
                 target_instrument, octave_shift, max_attempts, submitted_by, public_token_hash,
                 created_at, run_after)
            VALUES (%s, %s, 'marche.pdf', %s, %s, %s, %s, %s, %s, %s, %s,
                    now() - make_interval(secs => %s), now() + make_interval(secs => %s))
            """,
            (
                job_id,
                source_path or f"uploads/{job_id}/marche.pdf",
                title,
                instrument,
                pupitre,
                target,
                octave_shift,
                max_attempts,
                None if trial else submitter,
                os.urandom(32) if trial else None,
                age_s,
                run_in_s,
            ),
        )
        return job_id

    return insert


@pytest.fixture
def job_row(db: Database) -> JobRow:
    def fetch(job_id: uuid.UUID) -> DictRow:
        row = db.execute("SELECT * FROM processing_job WHERE id = %s", (job_id,)).fetchone()
        assert row is not None
        return row

    return fetch
