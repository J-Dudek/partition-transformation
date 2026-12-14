import dataclasses
import logging
import threading
import uuid
from collections.abc import Generator, Mapping
from contextlib import contextmanager
from pathlib import Path

import pytest

from jobs.model import (
    CorrectionSuccess,
    EngravingSuccess,
    JobSuccess,
    PartOutput,
    describe_correction,
    describe_engravings,
    describe_result,
    part_job_id,
)
from jobs.queue import JobQueue, QueueUnavailableError
from jobs.runner import (
    INTERNAL_ERROR,
    MISSING_CORRECTION,
    MISSING_MUSICXML,
    MISSING_UPLOAD,
    Runner,
    serve,
)
from jobs.storage import Storage, StorageError, result_paths
from pipeline.config import Orientation
from pipeline.errors import LayoutError, OmrError, ValidationError
from pipeline.layout import LayoutSettings
from pipeline.metadata import ScoreMetadata
from pipeline.process import Correction, Engraving, PartResult, ProcessRequest, ProcessResult
from pipeline.render_pdf import PageHeader
from tests.jobs.fakes import FakeQueue, make_correct_job, make_engrave_job, make_job

PART = PartResult(
    engravings=(
        Engraving(Orientation.PORTRAIT, b"%PDF-1.7 vertical", 1, 9.0),
        Engraving(Orientation.LANDSCAPE, b"%PDF-1.7 horizontal", 1, 8.5),
    ),
    musicxml="<score-partwise/>",
    metadata=ScoreMetadata("Marche", None, None, None, None, 2),
    issues=(),
    needs_review=False,
    transposition=None,
)
SECOND_PART = dataclasses.replace(
    PART,
    engravings=(
        Engraving(Orientation.PORTRAIT, b"%PDF-1.7 vertical 2", 1, 9.0),
        Engraving(Orientation.LANDSCAPE, b"%PDF-1.7 horizontal 2", 1, 8.5),
    ),
    musicxml="<score-partwise version='2'/>",
    metadata=ScoreMetadata("Marche", None, None, None, None, 3),
)
RESULT = ProcessResult(parts=(PART,), skipped_pages=())


class FakeProcessor:
    def __init__(self, outcome: ProcessResult | Exception = RESULT) -> None:
        self.outcome = outcome
        self.requests: list[ProcessRequest] = []
        self.workdirs: list[Path] = []

    def __call__(self, request: ProcessRequest, workdir: Path) -> ProcessResult:
        self.requests.append(request)
        self.workdirs.append(workdir)
        assert workdir.is_dir()
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


@pytest.fixture
def storage(tmp_path: Path) -> Storage:
    volume = Storage(tmp_path / "volume")
    volume.write("uploads/depot.png", b"image")
    return volume


def _runner(
    queue: JobQueue, storage: Storage, processor: FakeProcessor | None = None, **overrides: object
) -> Runner:
    runner = Runner(
        queue=queue,
        storage=storage,
        processor=processor or FakeProcessor(),
        worker_id="nas-1",
        lease_s=900.0,
        retry_delay_s=60.0,
    )
    return dataclasses.replace(runner, **overrides)


def test_sans_job_disponible_rien_n_est_traite(storage: Storage) -> None:
    queue, processor = FakeQueue(), FakeProcessor()
    assert not _runner(queue, storage, processor).run_once()
    assert queue.claims == [("nas-1", 900.0)]
    assert processor.requests == []


def test_un_job_traite_range_les_deux_pdf_et_le_musicxml_sur_le_volume(storage: Storage) -> None:
    job = make_job()
    queue, processor = FakeQueue(pending=[job]), FakeProcessor()

    assert _runner(queue, storage, processor).run_once()

    request = processor.requests[0]
    assert request.data == b"image"
    assert request.filename == "marche.png"
    assert request.overrides.pupitre == 2
    paths = result_paths(job.id)
    for engraving in PART.engravings:
        assert storage.read(paths.pdf(engraving.orientation)) == engraving.pdf
    assert storage.read(paths.musicxml) == PART.musicxml.encode()
    [(done, success)] = queue.successes
    assert done == job
    assert success == JobSuccess((_output(job.id, PART),))
    assert not processor.workdirs[0].exists()  # dossier de travail nettoyé


def _output(job_id: uuid.UUID, part: PartResult, skipped_pages: tuple[int, ...] = ()) -> PartOutput:
    paths = result_paths(job_id)
    return PartOutput(
        job_id,
        {orientation: paths.pdf(orientation) for orientation in Orientation},
        paths.musicxml,
        describe_result(part, skipped_pages=skipped_pages),
    )


def test_les_pages_originales_de_chaque_partie_sont_rangees_avec_elle(storage: Storage) -> None:
    job = make_job()
    second = dataclasses.replace(SECOND_PART, originals=(b"\xff\xd8 page 3",))
    with_originals = dataclasses.replace(PART, originals=(b"\xff\xd8 page 1", b"\xff\xd8 page 2"))
    result = ProcessResult(parts=(with_originals, second), skipped_pages=())
    queue = FakeQueue(pending=[job])

    _runner(queue, storage, FakeProcessor(result)).run_once()

    first_paths, second_paths = result_paths(job.id), result_paths(part_job_id(job.id, 2))
    assert [storage.read(first_paths.original(page)) for page in (1, 2)] == list(
        with_originals.originals
    )
    assert storage.read(second_paths.original(1)) == b"\xff\xd8 page 3"
    [(_, success)] = queue.successes
    assert isinstance(success, JobSuccess)
    assert [part.result["original_pages"] for part in success.parts] == [2, 1]


def test_chaque_partie_suivante_du_fichier_est_rangee_pour_son_propre_job(
    storage: Storage,
) -> None:
    job = make_job()
    result = ProcessResult(parts=(PART, SECOND_PART), skipped_pages=(4,))
    queue = FakeQueue(pending=[job])

    _runner(queue, storage, FakeProcessor(result)).run_once()

    second_id = part_job_id(job.id, 2)
    paths = result_paths(second_id)
    for engraving in SECOND_PART.engravings:
        assert storage.read(paths.pdf(engraving.orientation)) == engraving.pdf
    assert storage.read(paths.musicxml) == SECOND_PART.musicxml.encode()
    [(_, success)] = queue.successes
    assert success == JobSuccess(
        (_output(job.id, PART, (4,)), _output(second_id, SECOND_PART, (4,)))
    )


def test_une_erreur_metier_echoue_sans_nouvelle_tentative(storage: Storage) -> None:
    error = OmrError("Aucune musique n'a été reconnue.", details="journal Audiveris")
    queue = FakeQueue(pending=[make_job()])

    _runner(queue, storage, FakeProcessor(error)).run_once()

    [failure] = queue.failures
    assert (failure.message, failure.details) == (error.message, error.details)
    assert failure.retry_in_s is None
    assert queue.successes == []


def test_une_erreur_inattendue_est_retentee_plus_tard(storage: Storage) -> None:
    queue = FakeQueue(pending=[make_job(attempts=2)])

    _runner(queue, storage, FakeProcessor(RuntimeError("disque plein"))).run_once()

    [failure] = queue.failures
    assert failure.message == INTERNAL_ERROR
    assert "Traceback" in failure.details
    assert "disque plein" in failure.details
    assert failure.retry_in_s == 120.0  # délai croissant avec les tentatives


def test_un_depot_introuvable_echoue_sans_nouvelle_tentative(storage: Storage) -> None:
    queue = FakeQueue(pending=[make_job(source_path="uploads/absent.pdf")])
    processor = FakeProcessor()

    _runner(queue, storage, processor).run_once()

    [failure] = queue.failures
    assert failure.message == MISSING_UPLOAD
    assert "uploads/absent.pdf" in failure.details
    assert failure.retry_in_s is None
    assert processor.requests == []


def test_un_bail_perdu_est_signale(storage: Storage, caplog: pytest.LogCaptureFixture) -> None:
    queue = FakeQueue(pending=[make_job()], keep_lease=False)
    with caplog.at_level(logging.WARNING, logger="jobs"):
        assert _runner(queue, storage).run_once()
    assert "bail perdu" in caplog.text


def test_la_boucle_enchaine_les_jobs_puis_attend(storage: Storage) -> None:
    stop = threading.Event()
    queue = FakeQueue(pending=[make_job(), make_job()], stop=stop)
    processor = FakeProcessor()

    _runner(queue, storage, processor).run_forever(stop, poll_s=5.0)

    assert len(processor.requests) == 2
    assert queue.waits == [5.0]  # attente seulement quand la file est vide
    assert queue.released_for == ["nas-1"] * 3  # jobs abandonnés libérés à chaque tour


def test_le_service_se_reconnecte_quand_la_base_est_indisponible(storage: Storage) -> None:
    stop = threading.Event()
    queue = FakeQueue(stop=stop)
    attempts: list[int] = []

    def connect() -> JobQueue:
        attempts.append(1)
        if len(attempts) == 1:
            raise QueueUnavailableError("connexion refusée")
        return queue

    serve(
        connect,
        lambda connected: _runner(connected, storage),
        stop=stop,
        poll_s=1.0,
        reconnect_delay_s=0.01,
    )

    assert len(attempts) == 2
    assert queue.waits == [1.0]
    assert queue.closed


def test_le_dossier_de_travail_est_injectable(storage: Storage, tmp_path: Path) -> None:
    workdir = tmp_path / "travail"

    @contextmanager
    def fixed_workdir() -> Generator[Path]:
        workdir.mkdir()
        yield workdir

    processor = FakeProcessor()
    _runner(FakeQueue(pending=[make_job()]), storage, processor, workdirs=fixed_workdir).run_once()

    assert processor.workdirs == [workdir]


REENGRAVED = (
    Engraving(Orientation.PORTRAIT, b"%PDF-1.7 vertical regrave", 2, 7.0, LayoutSettings(7.0)),
    Engraving(Orientation.LANDSCAPE, b"%PDF-1.7 horizontal regrave", 1, 8.1),
)


class FakeEngraver:
    def __init__(self, outcome: tuple[Engraving, ...] | Exception = REENGRAVED) -> None:
        self.outcome = outcome
        self.calls: list[tuple[str, PageHeader, Mapping[Orientation, LayoutSettings]]] = []

    def __call__(
        self, musicxml: str, header: PageHeader, layouts: Mapping[Orientation, LayoutSettings]
    ) -> tuple[Engraving, ...]:
        self.calls.append((musicxml, header, layouts))
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def test_une_regravure_remplace_les_pdf_sans_refaire_la_reconnaissance(storage: Storage) -> None:
    job = make_engrave_job()
    storage.write(job.musicxml_path, b"<score-partwise/>")
    queue, processor, engraver = FakeQueue(pending=[job]), FakeProcessor(), FakeEngraver()

    assert _runner(queue, storage, processor, engraver=engraver).run_once()

    assert processor.requests == []
    assert engraver.calls == [("<score-partwise/>", job.header, job.layouts)]
    paths = result_paths(job.id)
    for engraving in REENGRAVED:
        assert storage.read(paths.pdf(engraving.orientation)) == engraving.pdf
    [(done, success)] = queue.successes
    assert done == job
    assert success == EngravingSuccess(
        {orientation: paths.pdf(orientation) for orientation in Orientation},
        describe_engravings(REENGRAVED),
    )


def test_une_regravure_sans_partition_reconnue_echoue_sans_nouvelle_tentative(
    storage: Storage,
) -> None:
    queue = FakeQueue(pending=[make_engrave_job()])
    assert _runner(queue, storage, engraver=FakeEngraver()).run_once()
    [failure] = queue.failures
    assert (failure.message, failure.retry_in_s) == (MISSING_MUSICXML, None)


def test_une_mise_en_page_impossible_est_expliquee_sans_nouvelle_tentative(
    storage: Storage,
) -> None:
    job = make_engrave_job()
    storage.write(job.musicxml_path, b"<score-partwise/>")
    queue = FakeQueue(pending=[job])
    engraver = FakeEngraver(LayoutError("La hauteur de portée doit être comprise entre 5 et 9,6."))
    assert _runner(queue, storage, engraver=engraver).run_once()
    [failure] = queue.failures
    assert failure.message.startswith("La hauteur de portée")
    assert failure.retry_in_s is None
    with pytest.raises(StorageError):  # l'ancienne gravure n'a pas été touchée
        storage.read(result_paths(job.id).pdf(Orientation.PORTRAIT))


CORRECTED = Correction(
    engravings=REENGRAVED,
    musicxml="<score-partwise version='corrige'/>",
    issues=(),
    needs_review=False,
)


class FakeCorrector:
    def __init__(self, outcome: Correction | Exception = CORRECTED) -> None:
        self.outcome = outcome
        self.calls: list[tuple[bytes, PageHeader, Mapping[Orientation, LayoutSettings]]] = []

    def __call__(
        self, data: bytes, header: PageHeader, layouts: Mapping[Orientation, LayoutSettings]
    ) -> Correction:
        self.calls.append((data, header, layouts))
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def test_une_correction_remplace_la_partition_et_les_pdf_sans_reconnaissance(
    storage: Storage,
) -> None:
    job = make_correct_job()
    storage.write(job.correction_path, b"PK corrige")
    queue, processor, corrector = FakeQueue(pending=[job]), FakeProcessor(), FakeCorrector()

    assert _runner(queue, storage, processor, corrector=corrector).run_once()

    assert processor.requests == []
    assert corrector.calls == [(b"PK corrige", job.header, job.layouts)]
    paths = result_paths(job.id)
    assert storage.read(paths.musicxml) == CORRECTED.musicxml.encode("utf-8")
    for engraving in REENGRAVED:
        assert storage.read(paths.pdf(engraving.orientation)) == engraving.pdf
    [(done, success)] = queue.successes
    assert done == job
    assert success == CorrectionSuccess(
        {orientation: paths.pdf(orientation) for orientation in Orientation},
        describe_correction(CORRECTED),
    )


def test_une_correction_illisible_est_expliquee_sans_toucher_a_la_partie(
    storage: Storage,
) -> None:
    job = make_correct_job()
    storage.write(job.correction_path, b"%PDF")
    storage.write(result_paths(job.id).musicxml, b"<score-partwise/>")
    queue = FakeQueue(pending=[job])
    corrector = FakeCorrector(ValidationError("Ce fichier n'est pas un MusicXML lisible."))

    assert _runner(queue, storage, corrector=corrector).run_once()

    [failure] = queue.failures
    assert (failure.message, failure.retry_in_s) == (
        "Ce fichier n'est pas un MusicXML lisible.",
        None,
    )
    assert storage.read(result_paths(job.id).musicxml) == b"<score-partwise/>"


def test_une_correction_introuvable_echoue_sans_nouvelle_tentative(storage: Storage) -> None:
    queue = FakeQueue(pending=[make_correct_job()])
    assert _runner(queue, storage, corrector=FakeCorrector()).run_once()
    [failure] = queue.failures
    assert (failure.message, failure.retry_in_s) == (MISSING_CORRECTION, None)
