import dataclasses

import pytest

from pipeline.config import (
    A5,
    DEFAULT_CONFIG,
    Margins,
    Orientation,
    PageFormat,
    PipelineConfig,
)


def test_le_format_a5_mesure_419_53_par_595_28_points() -> None:
    assert A5.width_pt == pytest.approx(419.53, abs=0.01)
    assert A5.height_pt == pytest.approx(595.28, abs=0.01)


def test_la_configuration_par_defaut_vise_le_a5() -> None:
    assert DEFAULT_CONFIG.page == A5


def test_le_a5_horizontal_mesure_595_28_par_419_53_points() -> None:
    landscape = A5.oriented(Orientation.LANDSCAPE)
    assert landscape.width_pt == pytest.approx(595.28, abs=0.01)
    assert landscape.height_pt == pytest.approx(419.53, abs=0.01)


def test_l_orientation_ne_depend_pas_du_sens_de_depart() -> None:
    landscape = A5.oriented(Orientation.LANDSCAPE)
    assert A5.oriented(Orientation.PORTRAIT) == A5
    assert landscape.oriented(Orientation.PORTRAIT) == A5
    assert landscape.oriented(Orientation.LANDSCAPE) == landscape


def test_la_configuration_se_decline_dans_chaque_sens() -> None:
    landscape = DEFAULT_CONFIG.oriented(Orientation.LANDSCAPE)
    assert landscape.page == A5.oriented(Orientation.LANDSCAPE)
    assert landscape.music_width_mm == pytest.approx(DEFAULT_CONFIG.music_width_mm + 62.0)
    assert landscape.music_height_mm == pytest.approx(DEFAULT_CONFIG.music_height_mm - 62.0)
    assert landscape.margins == DEFAULT_CONFIG.margins
    assert landscape.min_staff_height_mm == DEFAULT_CONFIG.min_staff_height_mm
    assert DEFAULT_CONFIG.oriented(Orientation.PORTRAIT) == DEFAULT_CONFIG


def test_la_zone_de_musique_retire_marges_et_en_tete() -> None:
    config = PipelineConfig(
        page=PageFormat("test", 100.0, 200.0),
        margins=Margins(top_mm=5.0, bottom_mm=6.0, left_mm=7.0, right_mm=8.0),
        header_height_mm=10.0,
    )
    assert config.music_width_mm == pytest.approx(100.0 - 7.0 - 8.0)
    assert config.music_top_mm == pytest.approx(5.0 + 10.0)
    assert config.music_height_mm == pytest.approx(200.0 - 5.0 - 10.0 - 6.0)


def test_la_configuration_est_immuable() -> None:
    with pytest.raises(dataclasses.FrozenInstanceError):
        DEFAULT_CONFIG.min_staff_height_mm = 1.0  # type: ignore[misc]


@pytest.mark.parametrize(
    "changes",
    [
        {"min_staff_height_mm": 0.0},
        {"min_staff_height_mm": 8.0, "max_staff_height_mm": 7.0},
        {"raster_dpi": 50},
        {"max_pages": 0},
        {"max_musicxml_bytes": 0},
        {"omr_min_interline_px": 30, "omr_target_interline_px": 20},
        {"header_height_mm": -1.0},
        {"manual_min_staff_height_mm": 0.0},
        {"manual_min_staff_height_mm": 9.0, "manual_max_staff_height_mm": 8.0},
        {"default_system_spacing": 30, "max_system_spacing": 24},
        {"max_measures_per_system": 0},
        {"omr_max_pixels": 0},
        {"section_min_gap_interlines": 0.0},
        {"section_gap_ratio": 1.0},
        {"heading_size_ratio": 0.0},
        {"heading_size_ratio": 1.5},
        {"heading_similarity": 1.5},
        {"min_lyrics_ratio": -0.1},
        {"min_lyrics_ratio": 1.5},
        {"max_flag_chord_ratio": -0.1},
        {"max_flag_chord_ratio": 1.5},
        {"flag_head_steps": (0, 7)},
        {"flag_head_steps": (6, 4)},
        {"min_copy_agreement": 0},
        {"min_copy_agreement": 1.5},
        {"original_preview_width_px": 0},
        {"original_jpeg_quality": 0},
        {"original_jpeg_quality": 101},
        # musique possible en vertical, mais pas en horizontal (page trop basse)
        {"page": PageFormat("étroit", 100.0, 200.0), "header_height_mm": 90.0},
    ],
)
def test_une_configuration_incoherente_est_refusee(changes: dict[str, object]) -> None:
    with pytest.raises(ValueError, match="configuration"):
        dataclasses.replace(DEFAULT_CONFIG, **changes)
