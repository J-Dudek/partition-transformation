"""Doublures du service : file de jobs en mémoire."""

import threading
import uuid
from dataclasses import dataclass, field

from jobs.model import (
    CorrectionSuccess,
    CorrectJob,
    EngraveJob,
    EngravingSuccess,
    Job,
    JobSuccess,
    QueuedJob,
)
from jobs.storage import result_paths
from pipeline.config import Orientation
from pipeline.layout import LayoutSettings
from pipeline.metadata import MetadataOverrides
from pipeline.render_pdf import PageHeader


def make_job(
    *,
    source_path: str = "uploads/depot.png",
    attempts: int = 1,
    max_attempts: int = 3,
    target: str | None = None,
) -> Job:
    return Job(
        id=uuid.uuid4(),
        source_path=source_path,
        original_filename="marche.png",
        overrides=MetadataOverrides(title="Marche", pupitre=2),
        target_instrument=target,
        octave_shift=0,
        attempts=attempts,
        max_attempts=max_attempts,
    )


def make_engrave_job(*, musicxml_path: str | None = None, attempts: int = 1) -> EngraveJob:
    job_id = uuid.uuid4()
    return EngraveJob(
        id=job_id,
        musicxml_path=musicxml_path or f"results/{job_id}/partie.musicxml",
        header=PageHeader("Marche", "Trompette Sib 2"),
        layouts={Orientation.PORTRAIT: LayoutSettings(staff_height_mm=7.0, measures_per_system=4)},
        attempts=attempts,
        max_attempts=3,
    )


def make_correct_job(*, attempts: int = 1) -> CorrectJob:
    job_id = uuid.uuid4()
    return CorrectJob(
        id=job_id,
        correction_path=result_paths(job_id).correction,
        header=PageHeader("Marche", "Trompette Sib 2"),
        layouts={Orientation.PORTRAIT: LayoutSettings(measures_per_system=4)},
        attempts=attempts,
        max_attempts=3,
    )


type Success = JobSuccess | EngravingSuccess | CorrectionSuccess


@dataclass
class Failure:
    job: QueuedJob
    message: str
    details: str
    retry_in_s: float | None


@dataclass
class FakeQueue:
    pending: list[QueuedJob] = field(default_factory=list[QueuedJob])
    claims: list[tuple[str, float]] = field(default_factory=list[tuple[str, float]])
    successes: list[tuple[QueuedJob, Success]] = field(
        default_factory=list[tuple[QueuedJob, Success]]
    )
    failures: list[Failure] = field(default_factory=list[Failure])
    released_for: list[str] = field(default_factory=list[str])
    closed: bool = False
    waits: list[float] = field(default_factory=list[float])
    stop_after_waits: int | None = None
    stop: threading.Event | None = None
    keep_lease: bool = True

    def claim(self, worker_id: str, lease_s: float) -> QueuedJob | None:
        self.claims.append((worker_id, lease_s))
        return self.pending.pop(0) if self.pending else None

    def succeed(self, job: QueuedJob, worker_id: str, success: Success) -> bool:
        self.successes.append((job, success))
        return self.keep_lease

    def fail(
        self,
        job: QueuedJob,
        worker_id: str,
        message: str,
        details: str,
        *,
        retry_in_s: float | None,
    ) -> bool:
        self.failures.append(Failure(job, message, details, retry_in_s))
        return self.keep_lease

    def release_abandoned(self, worker_id: str) -> int:
        self.released_for.append(worker_id)
        return 0

    def wait(self, timeout_s: float) -> None:
        self.waits.append(timeout_s)
        if self.stop is not None and len(self.waits) >= (self.stop_after_waits or 1):
            self.stop.set()

    def close(self) -> None:
        self.closed = True
