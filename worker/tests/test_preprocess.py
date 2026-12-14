import dataclasses

import cv2
import numpy as np
import pytest
from numpy.typing import NDArray

from pipeline.config import PipelineConfig
from pipeline.errors import PreprocessError
from pipeline.ingest import PageImage
from pipeline.preprocess import (
    PreprocessedPage,
    binarize,
    estimate_skew,
    estimate_staff_scale,
    find_staves,
    normalize_illumination,
    preprocess,
)
from tests.builders import StaffSpec, decode_image, staff_image


def _page(spec: StaffSpec, index: int = 0) -> PageImage:
    return PageImage(index=index, pixels=staff_image(spec), dpi=300.0)


def _stacked_page(spec: StaffSpec, *, copies: int, gap: int) -> PageImage:
    """Plusieurs parties imprimées l'une sous l'autre, séparées par une bande de papier."""
    paper = np.full((gap, spec.width), spec.paper_gray, dtype=np.uint8)
    blocks: list[NDArray[np.uint8]] = []
    for position in range(copies):
        if position:
            blocks.append(paper)
        blocks.append(staff_image(spec))
    return PageImage(index=0, pixels=np.vstack(blocks), dpi=300.0)


def _staff_count(page: PreprocessedPage) -> int:
    return len(find_staves(page.pixels, page.scale))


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


def test_l_agrandissement_reste_sous_la_taille_acceptee_par_audiveris(
    config: PipelineConfig,
) -> None:
    limited = dataclasses.replace(config, omr_max_pixels=1_000_000)
    spec = StaffSpec(interline=10, height=800, width=1000)  # ×2,2 : 3,9 Mpx sans plafond
    page = preprocess([_page(spec)], config=limited).pages[0]
    assert page.pixels.size <= limited.omr_max_pixels
    assert 1.0 < page.resize_factor < limited.omr_target_interline_px / spec.interline


def test_une_trop_grande_image_est_reduite_meme_si_l_interligne_convient(
    config: PipelineConfig,
) -> None:
    limited = dataclasses.replace(config, omr_max_pixels=500_000)
    page = preprocess([_page(StaffSpec(interline=20))], config=limited).pages[0]
    assert page.pixels.size <= limited.omr_max_pixels
    assert page.resize_factor < 1.0


def _original(page: PreprocessedPage) -> NDArray[np.uint8]:
    return decode_image(page.original)


def test_chaque_partie_de_la_page_garde_son_original_redresse_et_reduit(
    config: PipelineConfig,
) -> None:
    small = dataclasses.replace(config, original_preview_width_px=500)
    spec = StaffSpec(interline=22, staves=4, angle_deg=3.0)
    pages = preprocess([_stacked_page(spec, copies=2, gap=400)], config=small).pages
    originals = [_original(page) for page in pages]
    assert [original.shape[1] for original in originals] == [500, 500]
    for page, original in zip(pages, originals, strict=True):
        # même cadrage que l'image reconnue, portées droites, en niveaux de gris
        height, width = page.pixels.shape
        assert original.shape[0] == pytest.approx(500 * height / width, abs=2)
        assert estimate_skew(binarize(original)) == pytest.approx(0.0, abs=0.2)
        assert len(np.unique(original)) > 2


def test_un_original_plus_etroit_que_l_apercu_n_est_pas_agrandi(config: PipelineConfig) -> None:
    spec = StaffSpec(width=800, height=600, staves=2)
    page = preprocess([_page(spec)], config=config).pages[0]
    assert config.original_preview_width_px > spec.width
    assert _original(page).shape == (spec.height, spec.width)


def test_les_portees_d_une_page_sont_reperees() -> None:
    spec = StaffSpec(interline=20, staves=4)
    binary = binarize(staff_image(spec))
    staves = find_staves(binary, estimate_staff_scale(binary))
    assert len(staves) == spec.staves
    assert all(
        staff.bottom - staff.top == pytest.approx(4 * spec.interline, abs=2) for staff in staves
    )
    assert [staff.top for staff in staves] == sorted(staff.top for staff in staves)


def test_deux_parties_imprimees_sur_une_page_sont_separees(config: PipelineConfig) -> None:
    spec = StaffSpec(interline=22, staves=4)
    result = preprocess([_stacked_page(spec, copies=2, gap=400)], config=config)
    assert [page.index for page in result.pages] == [0, 0]
    assert [_staff_count(page) for page in result.pages] == [4, 4]


def test_un_grand_espace_ordinaire_ne_coupe_pas_la_page(config: PipelineConfig) -> None:
    # deux fois plus d'espace qu'entre les autres portées (coda, changement de section)
    spec = StaffSpec(interline=22, staves=4)
    result = preprocess([_stacked_page(spec, copies=2, gap=0)], config=config)
    assert [_staff_count(page) for page in result.pages] == [8]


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
