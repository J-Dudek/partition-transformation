import dataclasses
import zipfile
from collections.abc import Callable, Sequence
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from pipeline.config import PipelineConfig
from pipeline.errors import OmrError
from pipeline.omr import CommandResult, CommandTimeoutError, recognize, run_command
from pipeline.preprocess import PreprocessedPage, StaffScale
from tests.builders import build_score_xml

Writer = Callable[[Path], None]


class FakeAudiveris:
    """Simule la ligne de commande d'Audiveris : enregistre l'appel, écrit des résultats."""

    def __init__(self, writer: Writer | None = None, returncode: int = 0) -> None:
        self.writer = writer
        self.returncode = returncode
        self.calls: list[tuple[list[str], float]] = []

    def __call__(self, args: Sequence[str], *, timeout_s: float) -> CommandResult:
        self.calls.append((list(args), timeout_s))
        output = Path(args[args.index("-output") + 1])
        if self.writer is not None:
            self.writer(output)
        return CommandResult(returncode=self.returncode, stdout="journal", stderr="erreurs")

    @property
    def input_file(self) -> Path:
        args = self.calls[0][0]
        return Path(args[args.index("--") + 1])


def _pages(count: int = 2) -> list[PreprocessedPage]:
    scale = StaffScale(interline_px=22.0, line_thickness_px=3.0)
    return [
        PreprocessedPage(
            index=index,
            pixels=np.full((60, 80), 255 - index, dtype=np.uint8),
            skew_deg=0.0,
            scale=scale,
            resize_factor=1.0,
            original=b"",
        )
        for index in range(count)
    ]


def _write_mxl(path: Path, musicxml: str, root: str = "partition.xml") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    container = (
        '<?xml version="1.0" encoding="UTF-8"?><container><rootfiles>'
        f'<rootfile full-path="{root}"/></rootfiles></container>'
    )
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("META-INF/container.xml", container)
        archive.writestr(root, musicxml)


def test_audiveris_est_lance_en_mode_batch_avec_export(
    tmp_path: Path, config: PipelineConfig
) -> None:
    xml = build_score_xml(measures=2)
    fake = FakeAudiveris(lambda out: _write_mxl(out / "input" / "input.mxl", xml))
    configured = dataclasses.replace(config, audiveris_command=("java", "-jar", "audiveris.jar"))

    result = recognize(_pages(), workdir=tmp_path, runner=fake, config=configured)

    args, timeout = fake.calls[0]
    assert args[:3] == ["java", "-jar", "audiveris.jar"]
    assert {"-batch", "-export", "-output"} <= set(args)
    assert timeout == configured.omr_timeout_s
    assert result.movements == (xml,)
    assert "journal" in result.log


def test_les_pages_sont_transmises_dans_un_tiff_multipage(
    tmp_path: Path, config: PipelineConfig
) -> None:
    xml = build_score_xml(measures=2)
    fake = FakeAudiveris(lambda out: _write_mxl(out / "input.mxl", xml))
    pages = _pages(3)

    recognize(pages, workdir=tmp_path, runner=fake, config=config)

    with Image.open(fake.input_file) as tiff:
        assert getattr(tiff, "n_frames", 1) == 3
        for index, page in enumerate(pages):
            tiff.seek(index)
            assert np.array_equal(np.asarray(tiff.convert("L")), page.pixels)


def test_les_mouvements_sont_rendus_dans_l_ordre(tmp_path: Path, config: PipelineConfig) -> None:
    first, second, tenth = (build_score_xml(measures=n) for n in (1, 2, 3))

    def write(out: Path) -> None:
        _write_mxl(out / "input.mvt10.mxl", tenth)
        _write_mxl(out / "input.mvt2.mxl", second)
        (out / "input.mvt1.xml").write_text(first, encoding="utf-8")
        (out / "input-20261211.log").write_text("journal", encoding="utf-8")

    result = recognize(_pages(), workdir=tmp_path, runner=FakeAudiveris(write), config=config)
    assert result.movements == (first, second, tenth)


def test_un_mxl_sans_container_est_lu_quand_meme(tmp_path: Path, config: PipelineConfig) -> None:
    xml = build_score_xml(measures=1)

    def write(out: Path) -> None:
        out.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(out / "input.mxl", "w") as archive:
            archive.writestr("input.xml", xml)

    result = recognize(_pages(), workdir=tmp_path, runner=FakeAudiveris(write), config=config)
    assert result.movements == (xml,)


def test_un_code_de_retour_non_nul_est_une_erreur(tmp_path: Path, config: PipelineConfig) -> None:
    with pytest.raises(OmrError, match="échoué") as error:
        recognize(_pages(), workdir=tmp_path, runner=FakeAudiveris(returncode=2), config=config)
    assert "erreurs" in error.value.details


def test_aucune_musique_reconnue_est_une_erreur(tmp_path: Path, config: PipelineConfig) -> None:
    with pytest.raises(OmrError, match="Aucune musique"):
        recognize(_pages(), workdir=tmp_path, runner=FakeAudiveris(), config=config)


def test_un_mxl_corrompu_est_une_erreur(tmp_path: Path, config: PipelineConfig) -> None:
    def write(out: Path) -> None:
        out.mkdir(parents=True, exist_ok=True)
        (out / "input.mxl").write_bytes(b"pas un zip")

    with pytest.raises(OmrError, match="illisible"):
        recognize(_pages(), workdir=tmp_path, runner=FakeAudiveris(write), config=config)


def test_un_depassement_de_delai_est_une_erreur(tmp_path: Path, config: PipelineConfig) -> None:
    def slow(args: Sequence[str], *, timeout_s: float) -> CommandResult:
        raise CommandTimeoutError(timeout_s)

    with pytest.raises(OmrError, match="trop de temps"):
        recognize(_pages(), workdir=tmp_path, runner=slow, config=config)


def test_un_audiveris_absent_est_une_erreur(tmp_path: Path, config: PipelineConfig) -> None:
    missing = dataclasses.replace(config, audiveris_command=("/chemin/inexistant/audiveris",))
    with pytest.raises(OmrError, match="indisponible"):
        recognize(_pages(), workdir=tmp_path, config=missing)


def test_sans_page_il_n_y_a_rien_a_reconnaitre(tmp_path: Path, config: PipelineConfig) -> None:
    with pytest.raises(OmrError, match="Aucune page"):
        recognize([], workdir=tmp_path, runner=FakeAudiveris(), config=config)


def test_l_execution_reelle_capture_les_sorties() -> None:
    result = run_command(["sh", "-c", "echo bonjour; echo souci >&2; exit 3"], timeout_s=5)
    assert result == CommandResult(returncode=3, stdout="bonjour\n", stderr="souci\n")


def test_l_execution_reelle_signale_le_depassement_de_delai() -> None:
    with pytest.raises(CommandTimeoutError):
        run_command(["sleep", "5"], timeout_s=0.1)
