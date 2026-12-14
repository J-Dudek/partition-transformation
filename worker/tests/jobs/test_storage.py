import uuid
from pathlib import Path

import pytest

from jobs.storage import Storage, StorageError, result_paths
from pipeline.config import Orientation


def test_un_fichier_ecrit_est_relu(tmp_path: Path) -> None:
    storage = Storage(tmp_path)
    storage.write("results/abc/partie.pdf", b"%PDF")
    assert storage.read("results/abc/partie.pdf") == b"%PDF"
    assert (tmp_path / "results" / "abc" / "partie.pdf").read_bytes() == b"%PDF"


def test_l_ecriture_remplace_sans_laisser_de_fichier_temporaire(tmp_path: Path) -> None:
    storage = Storage(tmp_path)
    storage.write("a/b.txt", b"un")
    storage.write("a/b.txt", b"deux")
    assert storage.read("a/b.txt") == b"deux"
    assert [path.name for path in (tmp_path / "a").iterdir()] == ["b.txt"]


@pytest.mark.parametrize("relative", ["../evasion.pdf", "/etc/passwd", "a/../../b", ""])
def test_un_chemin_hors_du_volume_est_refuse(tmp_path: Path, relative: str) -> None:
    storage = Storage(tmp_path / "volume")
    with pytest.raises(StorageError, match="volume"):
        storage.read(relative)
    with pytest.raises(StorageError, match="volume"):
        storage.write(relative, b"x")


def test_un_fichier_absent_est_signale(tmp_path: Path) -> None:
    with pytest.raises(StorageError, match="introuvable"):
        Storage(tmp_path).read("uploads/absent.pdf")


def test_les_resultats_sont_ranges_par_job() -> None:
    job_id = uuid.UUID("12345678-1234-5678-1234-567812345678")
    paths = result_paths(job_id)
    folder = "results/12345678-1234-5678-1234-567812345678"
    assert paths.pdf(Orientation.PORTRAIT) == f"{folder}/partie-portrait.pdf"
    assert paths.pdf(Orientation.LANDSCAPE) == f"{folder}/partie-landscape.pdf"
    assert paths.musicxml == f"{folder}/partie.musicxml"
    # conventions partagées avec l'API (ProcessingJob.originalPath, correctionPath)
    assert paths.original(2) == f"{folder}/original-2.jpg"
    assert paths.correction == f"{folder}/correction"
