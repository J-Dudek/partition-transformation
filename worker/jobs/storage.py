"""Fichiers sur le volume partagé avec l'API : dépôts lus, résultats écrits."""

import os
import tempfile
import uuid
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from pipeline.config import Orientation


class StorageError(Exception):
    """Chemin refusé ou fichier introuvable sur le volume."""


class Storage:
    def __init__(self, root: Path) -> None:
        self._root = root.resolve()

    def read(self, relative: str) -> bytes:
        path = self._resolve(relative)
        try:
            return path.read_bytes()
        except FileNotFoundError as error:
            raise StorageError(f"fichier introuvable sur le volume : {relative}") from error

    def write(self, relative: str, data: bytes) -> None:
        """Écriture atomique : l'API ne voit jamais de fichier à moitié écrit."""
        path = self._resolve(relative)
        path.parent.mkdir(parents=True, exist_ok=True)
        descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
        try:
            with os.fdopen(descriptor, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            Path(temporary).chmod(0o644)
            Path(temporary).replace(path)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise

    def _resolve(self, relative: str) -> Path:
        candidate = PurePosixPath(relative)
        if not relative or candidate.is_absolute():
            raise StorageError(f"chemin hors du volume : {relative!r}")
        path = (self._root / candidate).resolve()
        if not path.is_relative_to(self._root) or path == self._root:
            raise StorageError(f"chemin hors du volume : {relative!r}")
        return path


@dataclass(frozen=True)
class ResultPaths:
    """Chemins relatifs des fichiers produits pour un job : un PDF par sens de page, le MusicXML
    et les pages de l'original (l'API les retrouve par `ProcessingJob.originalPath`)."""

    folder: str

    def pdf(self, orientation: Orientation) -> str:
        return f"{self.folder}/partie-{orientation}.pdf"

    @property
    def musicxml(self) -> str:
        return f"{self.folder}/partie.musicxml"

    @property
    def correction(self) -> str:
        """MusicXML corrigé envoyé par le musicien (rangé par l'API, en clair ou compressé)."""
        return f"{self.folder}/correction"

    def original(self, page: int) -> str:
        """Page de l'original, à partir de 1."""
        return f"{self.folder}/original-{page}.jpg"


def result_paths(job_id: uuid.UUID) -> ResultPaths:
    return ResultPaths(f"results/{job_id}")
