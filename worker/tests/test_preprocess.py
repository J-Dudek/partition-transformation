import cv2
import numpy as np
import pytest
from numpy.typing import NDArray

from pipeline.config import PipelineConfig
from pipeline.errors import PreprocessError
from pipeline.ingest import PageImage
from pipeline.preprocess import (
    binarize,
    estimate_skew,
    estimate_staff_scale,
    normalize_illumination,
    preprocess,
)
from tests.builders import StaffSpec, staff_image


def _page(spec: StaffSpec, index: int = 0) -> PageImage:
    return PageImage(index=index, pixels=staff_image(spec), dpi=300.0)


def _black_ratio(binary: NDArray[np.uint8]) -> float:
    return float((binary == 0).mean())


@pytest.mark.parametrize(("interline", "thickness"), [(12, 2), (20, 3), (31, 4)])
def test_l_interligne_et_l_epaisseur_des_lignes_sont_mesures(
    interline: int, thickness: int
) -> None:
    spec = StaffSpec(interline=interline, thickness=thickness, height=1400)
    scale = estimate_staff_scale(binarize(staff_image(spec)))
    assert scale.interline_px == pytest.approx(interline, abs=0.5)
    assert scale.line_thickness_px == pytest.approx(thickness, abs=0.5)
    assert scale.staff_height_px == pytest.approx(4 * interline + thickness, abs=2.5)


@pytest.mark.parametrize("angle", [-7.0, -2.5, 0.0, 1.2, 4.0])
def test_l_inclinaison_des_portees_est_mesuree(angle: float) -> None:
    binary = binarize(staff_image(StaffSpec(angle_deg=angle)))
    assert estimate_skew(binary) == pytest.approx(angle, abs=0.1)


def test_l_ombre_d_une_photo_est_effacee_avant_binarisation() -> None:
    clean = binarize(staff_image(StaffSpec()))
    shadowed_spec = StaffSpec(shadow=0.75)
    naive = binarize(staff_image(shadowed_spec))
    corrected = binarize(normalize_illumination(staff_image(shadowed_spec)))

    def corner(image: NDArray[np.uint8]) -> NDArray[np.uint8]:
        height, width = image.shape
        return image[height // 2 :, width // 2 :]

    # sans correction, une partie du papier ombré devient noire
    assert _black_ratio(corner(naive)) > 2 * _black_ratio(corner(clean))
    assert _black_ratio(corner(corrected)) == pytest.approx(_black_ratio(corner(clean)), abs=0.01)


def test_une_photo_inclinee_bruitee_et_ombree_est_redressee(config: PipelineConfig) -> None:
    spec = StaffSpec(angle_deg=3.0, noise_sigma=12.0, shadow=0.5, interline=22)
    result = preprocess([_page(spec)], config=config)
    page = result.pages[0]
    assert set(np.unique(page.pixels).tolist()) <= {0, 255}
    assert page.skew_deg == pytest.approx(3.0, abs=0.1)
    assert estimate_skew(page.pixels) == pytest.approx(0.0, abs=0.1)
    assert page.scale.interline_px == pytest.approx(22, abs=0.6)
    assert page.resize_factor == 1.0
    assert result.skipped == ()


def test_le_contenu_n_est_pas_rogne_par_le_redressement(config: PipelineConfig) -> None:
    spec = StaffSpec(angle_deg=6.0)
    page = preprocess([_page(spec)], config=config).pages[0]
    assert page.pixels.shape[0] >= spec.height
    assert page.pixels.shape[1] >= spec.width


@pytest.mark.parametrize("interline", [10, 50])
def test_l_image_est_mise_a_l_echelle_attendue_par_audiveris(
    interline: int, config: PipelineConfig
) -> None:
    spec = StaffSpec(interline=interline, height=4 * interline * 8, width=40 * interline)
    page = preprocess([_page(spec)], config=config).pages[0]
    target = config.omr_target_interline_px
    assert page.resize_factor == pytest.approx(target / interline, rel=0.05)
    assert page.scale.interline_px == pytest.approx(target, abs=1.0)


def test_une_page_sans_portee_est_ignoree(config: PipelineConfig) -> None:
    blank = PageImage(index=0, pixels=np.full((800, 600), 250, dtype=np.uint8), dpi=None)
    result = preprocess([blank, _page(StaffSpec(), index=1)], config=config)
    assert [page.index for page in result.pages] == [1]
    assert result.skipped == (0,)


def test_un_texte_sans_portee_n_est_pas_pris_pour_une_portee(config: PipelineConfig) -> None:
    rng = np.random.default_rng(7)
    text = np.full((1000, 800), 245, dtype=np.uint8)
    for row in range(60, 940, 34):  # interlignes de texte irréguliers
        x = 60
        while x < 700:
            width = int(rng.integers(6, 14))
            cv2.rectangle(text, (x, row), (x + width, row + 14), (0,), 2)
            x += width + int(rng.integers(3, 12))
    with pytest.raises(PreprocessError, match="Aucune portée"):
        preprocess([PageImage(index=0, pixels=text, dpi=None)], config=config)


def test_aucune_page_exploitable_est_une_erreur(config: PipelineConfig) -> None:
    blank = PageImage(index=0, pixels=np.full((500, 400), 255, dtype=np.uint8), dpi=None)
    with pytest.raises(PreprocessError, match="Aucune portée"):
        preprocess([blank], config=config)
