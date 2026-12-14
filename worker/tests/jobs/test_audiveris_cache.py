from pathlib import Path

from jobs.audiveris_cache import PART_LABEL, TITLE, train, training_score
from pipeline.process import ProcessRequest, ProcessResult
from tests.pdf import read_pages


def test_la_partition_d_entrainement_est_une_partie_titree_de_deux_pages() -> None:
    pages = read_pages(training_score())

    assert len(pages) == 2  # l'enchaînement des feuilles entre aussi dans le cache
    assert TITLE in pages[0].text
    assert PART_LABEL in pages[0].text


def test_l_entrainement_traite_la_partition_comme_un_depot() -> None:
    received: list[tuple[ProcessRequest, bool]] = []

    def processor(request: ProcessRequest, workdir: Path) -> ProcessResult:
        received.append((request, workdir.is_dir()))
        return ProcessResult(parts=(), skipped_pages=())

    train(processor)

    ((request, had_workdir),) = received
    assert had_workdir
    assert request.filename is not None
    assert request.filename.endswith(".pdf")
    assert [page.text for page in read_pages(request.data)] == [
        page.text for page in read_pages(training_score())
    ]
