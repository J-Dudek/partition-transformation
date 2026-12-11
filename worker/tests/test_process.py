from collections.abc import Sequence
from pathlib import Path

import numpy as np
import pytest

from pipeline.config import Orientation, PipelineConfig
from pipeline.errors import MetadataError, PreprocessError, TransposeError
from pipeline.layout import LayoutSettings, layout
from pipeline.metadata import MetadataOverrides
from pipeline.musicxml import parse_score, text_expressions
from pipeline.omr import CommandResult
from pipeline.process import ProcessRequest, engrave, process
from pipeline.render_pdf import PageHeader, render_pdf
from tests.builders import StaffSpec, build_score_xml, encode_image, staff_image
from tests.pdf import read_pages


class FakeAudiveris:
    def __init__(self, musicxml: str) -> None:
        self.musicxml = musicxml
        self.calls = 0

    def __call__(self, args: Sequence[str], *, timeout_s: float) -> CommandResult:
        self.calls += 1
        output = Path(args[args.index("-output") + 1])
        (output / "input.xml").write_text(self.musicxml, encoding="utf-8")
        return CommandResult(0, "", "")


def _photo(spec: StaffSpec) -> bytes:
    return encode_image(staff_image(spec), "JPEG", quality=90)


@pytest.mark.parametrize(
    ("orientation", "size_pt"),
    [(Orientation.PORTRAIT, (419.53, 595.28)), (Orientation.LANDSCAPE, (595.28, 419.53))],
)
def test_une_photo_devient_une_partie_a5_avec_en_tete_dans_chaque_sens(
    tmp_path: Path, config: PipelineConfig, orientation: Orientation, size_pt: tuple[float, float]
) -> None:
    recognized = build_score_xml(measures=24, title="Marche de test")
    request = ProcessRequest(data=_photo(StaffSpec(angle_deg=2.0, shadow=0.4)), filename="p.jpg")

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    engraving = result.engraving(orientation)
    assert engraving.orientation is orientation
    pages = read_pages(engraving.pdf)
    assert len(pages) == engraving.page_count >= 1
    assert all(
        (page.width_pt, page.height_pt) == pytest.approx(size_pt, abs=0.01) for page in pages
    )
    text = pages[0].text
    assert "Marche de test" in text
    assert "Trompette Sib 1" in text
    assert result.metadata.part_label == "Trompette Sib 1"
    assert engraving.staff_height_mm >= config.min_staff_height_mm
    assert not result.needs_review
    assert result.skipped_pages == ()


def test_un_pdf_de_l_application_redepose_garde_son_titre(
    tmp_path: Path, config: PipelineConfig
) -> None:
    # Audiveris lit le titre de l'en-tête comme une indication de jeu sur la première mesure.
    printed = render_pdf(
        layout(build_score_xml(measures=8), config=config),
        PageHeader("Marche de la Fanfare", "Trompette Sib 2"),
        config=config,
    )
    recognized = build_score_xml(measures=8, title=None, words={1: "Marche de la Fanfare"})
    request = ProcessRequest(data=printed.data, filename="scan.pdf")

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert result.metadata.title == "Marche de la Fanfare"
    assert text_expressions(parse_score(result.musicxml)) == []


def test_la_partie_est_gravee_en_vertical_puis_en_horizontal(
    tmp_path: Path, config: PipelineConfig
) -> None:
    request = ProcessRequest(data=_photo(StaffSpec()), filename="p.jpg")
    result = process(
        request, workdir=tmp_path, runner=FakeAudiveris(build_score_xml()), config=config
    )
    assert [engraving.orientation for engraving in result.engravings] == list(Orientation)


def test_la_partie_peut_etre_transposee_pour_un_autre_instrument(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_score_xml(measures=4, key_sharps=2, pattern=(("D5", 1.0),))
    request = ProcessRequest(
        data=_photo(StaffSpec()), overrides=MetadataOverrides(pupitre=2), target="saxophone-alto"
    )

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert result.metadata.part_label == "Saxophone alto Mib 2"
    assert result.transposition == "P5"
    assert "<fifths>3</fifths>" in result.musicxml
    text = read_pages(result.engraving(Orientation.LANDSCAPE).pdf)[0].text
    assert "Saxophone alto Mib 2" in text


def test_sans_instrument_d_origine_la_transposition_est_impossible(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_score_xml(measures=2, part_names=("Partie",))
    request = ProcessRequest(data=_photo(StaffSpec()), target="saxophone-alto")
    with pytest.raises(TransposeError, match="instrument d'origine"):
        process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)


def test_les_anomalies_de_reconnaissance_sont_remontees(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_score_xml(measures=8, broken_measures=[2, 3, 4, 5, 6])
    request = ProcessRequest(data=_photo(StaffSpec()))

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert result.needs_review
    assert any(issue.code == "duree-mesure" for issue in result.issues)


def test_une_image_sans_portee_n_appelle_pas_audiveris(
    tmp_path: Path, config: PipelineConfig
) -> None:
    blank = encode_image(np.full((800, 600), 250, dtype=np.uint8))
    audiveris = FakeAudiveris(build_score_xml())
    with pytest.raises(PreprocessError):
        process(ProcessRequest(data=blank), workdir=tmp_path, runner=audiveris)
    assert audiveris.calls == 0


def test_un_instrument_cible_inconnu_est_refuse(tmp_path: Path, config: PipelineConfig) -> None:
    request = ProcessRequest(data=_photo(StaffSpec()), target="kazoo")
    with pytest.raises(MetadataError, match="kazoo"):
        process(request, workdir=tmp_path, runner=FakeAudiveris(build_score_xml()), config=config)


def test_la_gravure_automatique_est_celle_d_un_premier_traitement(
    tmp_path: Path, config: PipelineConfig
) -> None:
    request = ProcessRequest(data=_photo(StaffSpec()), filename="p.jpg")
    result = process(
        request, workdir=tmp_path, runner=FakeAudiveris(build_score_xml()), config=config
    )
    assert all(engraving.layout == LayoutSettings() for engraving in result.engravings)


def test_une_partie_reconnue_se_regrave_avec_les_reglages_de_chaque_sens(
    config: PipelineConfig,
) -> None:
    header = PageHeader("Marche de test", "Trompette Sib 1")
    portrait = LayoutSettings(staff_height_mm=5.5, system_spacing=10, measures_per_system=4)

    engravings = engrave(
        build_score_xml(measures=24),
        header,
        layouts={Orientation.PORTRAIT: portrait},
        config=config,
    )

    assert [engraving.orientation for engraving in engravings] == list(Orientation)
    vertical, horizontal = engravings
    assert vertical.layout == portrait
    assert vertical.staff_height_mm == pytest.approx(5.5)
    assert horizontal.layout == LayoutSettings()
    assert horizontal.staff_height_mm >= config.min_staff_height_mm
    pages = read_pages(vertical.pdf)
    assert len(pages) == vertical.page_count
    assert "Marche de test" in pages[0].text
