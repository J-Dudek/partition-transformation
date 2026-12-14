"""Boucle du worker : réclamer un job, le traiter, ranger le résultat."""

import logging
import tempfile
import threading
import traceback
import uuid
from collections.abc import Callable, Generator, Mapping, Sequence
from contextlib import AbstractContextManager, closing, contextmanager
from dataclasses import dataclass
from pathlib import Path

from jobs.model import (
    CorrectionSuccess,
    CorrectJob,
    EngraveJob,
    EngravingSuccess,
    Job,
    JobSuccess,
    PartOutput,
    QueuedJob,
    Success,
    describe_correction,
    describe_engravings,
    describe_result,
    part_job_id,
)
from jobs.queue import JobQueue, QueueUnavailableError
from jobs.storage import ResultPaths, Storage, StorageError, result_paths
from pipeline.config import Orientation
from pipeline.errors import PipelineError
from pipeline.layout import LayoutSettings
from pipeline.process import (
    Correction,
    Engraving,
    PartResult,
    ProcessRequest,
    ProcessResult,
    correct,
    engrave,
)
from pipeline.render_pdf import PageHeader

logger = logging.getLogger("jobs")

type Processor = Callable[[ProcessRequest, Path], ProcessResult]
type Engraver = Callable[
    [str, PageHeader, Mapping[Orientation, LayoutSettings]], tuple[Engraving, ...]
]
type Corrector = Callable[[bytes, PageHeader, Mapping[Orientation, LayoutSettings]], Correction]
INTERNAL_ERROR = "Erreur interne pendant le traitement : un administrateur doit vérifier."
MISSING_UPLOAD = "Le fichier déposé est introuvable : déposez-le à nouveau."
MISSING_MUSICXML = "La partition reconnue est introuvable : déposez-la à nouveau."
MISSING_CORRECTION = "Le MusicXML corrigé est introuvable : envoyez-le à nouveau."
_MISSING: dict[type, str] = {
    Job: MISSING_UPLOAD,
    EngraveJob: MISSING_MUSICXML,
    CorrectJob: MISSING_CORRECTION,
}


def engrave_part(
    musicxml: str, header: PageHeader, layouts: Mapping[Orientation, LayoutSettings]
) -> tuple[Engraving, ...]:
    return engrave(musicxml, header, layouts=layouts)


def correct_part(
    data: bytes, header: PageHeader, layouts: Mapping[Orientation, LayoutSettings]
) -> Correction:
    return correct(data, header, layouts=layouts)


@contextmanager
def temporary_workdir() -> Generator[Path]:
    with tempfile.TemporaryDirectory(prefix="partition-") as path:
        yield Path(path)


@dataclass(frozen=True)
class Runner:
    queue: JobQueue
    storage: Storage
    processor: Processor
    worker_id: str
    lease_s: float
    retry_delay_s: float
    workdirs: Callable[[], AbstractContextManager[Path]] = temporary_workdir
    engraver: Engraver = engrave_part
    corrector: Corrector = correct_part

    def run_once(self) -> bool:
        """Traite au plus un job ; vrai si un job a été réclamé."""
        job = self.queue.claim(self.worker_id, self.lease_s)
        if job is None:
            return False
        logger.info("job %s : tentative %d/%d", job.id, job.attempts, job.max_attempts)
        try:
            success = self._process(job)
        except StorageError as error:
            kept = self._fail(job, _MISSING[type(job)], str(error), retry_in_s=None)
        except PipelineError as error:
            kept = self._fail(job, error.message, error.details, retry_in_s=None)
        except Exception:  # toute autre erreur est un incident : on réessaie plus tard
            retry = self.retry_delay_s * job.attempts
            kept = self._fail(job, INTERNAL_ERROR, traceback.format_exc(), retry_in_s=retry)
        else:
            kept = self.queue.succeed(job, self.worker_id, success)
            logger.info("job %s : terminé", job.id)
        if not kept:
            logger.warning("job %s : bail perdu, le résultat n'a pas été enregistré", job.id)
        return True

    def run_forever(self, stop: threading.Event, poll_s: float) -> None:
        while not stop.is_set():
            self.queue.release_abandoned(self.worker_id)
            if not self.run_once():
                self.queue.wait(poll_s)

    def _process(self, job: QueuedJob) -> Success:
        if isinstance(job, EngraveJob):
            return self._engrave(job)
        if isinstance(job, CorrectJob):
            return self._correct(job)
        data = self.storage.read(job.source_path)
        with self.workdirs() as workdir:
            result = self.processor(job.request(data), workdir)
        return JobSuccess(
            tuple(
                self._store(part_job_id(job.id, number), part, result.skipped_pages)
                for number, part in enumerate(result.parts, start=1)
            )
        )

    def _store(
        self, job_id: uuid.UUID, part: PartResult, skipped_pages: Sequence[int]
    ) -> PartOutput:
        paths = result_paths(job_id)
        pdf_paths = self._write_pdfs(paths, part.engravings)
        self.storage.write(paths.musicxml, part.musicxml.encode("utf-8"))
        for page, original in enumerate(part.originals, start=1):
            self.storage.write(paths.original(page), original)
        result = describe_result(part, skipped_pages=skipped_pages)
        return PartOutput(job_id, pdf_paths, paths.musicxml, result)

    def _engrave(self, job: EngraveJob) -> EngravingSuccess:
        """Regravure : seules la mise en page et les PDF sont refaits, rien n'est écrit si
        l'une des deux gravures échoue."""
        musicxml = self.storage.read(job.musicxml_path).decode("utf-8")
        engravings = self.engraver(musicxml, job.header, job.layouts)
        pdf_paths = self._write_pdfs(result_paths(job.id), engravings)
        return EngravingSuccess(pdf_paths, describe_engravings(engravings))

    def _correct(self, job: CorrectJob) -> CorrectionSuccess:
        """Correction : rien n'est écrit tant que le MusicXML n'est pas contrôlé et gravé dans
        les deux sens ; la partition reconnue est alors remplacée."""
        data = self.storage.read(job.correction_path)
        correction = self.corrector(data, job.header, job.layouts)
        paths = result_paths(job.id)
        pdf_paths = self._write_pdfs(paths, correction.engravings)
        self.storage.write(paths.musicxml, correction.musicxml.encode("utf-8"))
        return CorrectionSuccess(pdf_paths, describe_correction(correction))

    def _write_pdfs(
        self, paths: ResultPaths, engravings: Sequence[Engraving]
    ) -> dict[Orientation, str]:
        pdf_paths = {
            engraving.orientation: paths.pdf(engraving.orientation) for engraving in engravings
        }
        for engraving in engravings:
            self.storage.write(pdf_paths[engraving.orientation], engraving.pdf)
        return pdf_paths

    def _fail(
        self, job: QueuedJob, message: str, details: str, *, retry_in_s: float | None
    ) -> bool:
        logger.warning("job %s : échec (%s)", job.id, message)
        return self.queue.fail(job, self.worker_id, message, details, retry_in_s=retry_in_s)


def serve(
    connect: Callable[[], JobQueue],
    make_runner: Callable[[JobQueue], Runner],
    *,
    stop: threading.Event,
    poll_s: float,
    reconnect_delay_s: float,
) -> None:
    """Fait tourner le worker jusqu'à l'arrêt, en se reconnectant si la base disparaît."""
    while not stop.is_set():
        try:
            with closing(connect()) as queue:
                make_runner(queue).run_forever(stop, poll_s)
        except QueueUnavailableError as error:
            logger.warning(
                "base indisponible (%s), nouvel essai dans %g s", error, reconnect_delay_s
            )
            stop.wait(reconnect_delay_s)
