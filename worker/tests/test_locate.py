import pytest

from pipeline.config import PipelineConfig
from pipeline.locate import MeasureBox, locate_measures
from pipeline.omr import SheetLayout, StaffBand, SystemLayout
from pipeline.split import Excerpt
from tests.builders import build_score_xml

WIDTH, HEIGHT, INTERLINE = 1000, 2000, 20.0


def _system(row: int, measures: int, parts: tuple[int, ...] = (1,)) -> SystemLayout:
    """Système de la ligne `row` : des mesures de 200 px à partir de x = 100, une portée de 80 px
    de haut par partie, tous les 150 px."""
    top = 200.0 + 600 * row
    return SystemLayout(
        measures=tuple((100.0 + 200 * i, 300.0 + 200 * i) for i in range(measures)),
        staves=tuple(
            StaffBand(part, top + 150 * rank, top + 150 * rank + 80)
            for rank, part in enumerate(parts)
        ),
    )


def _sheet(*systems: SystemLayout) -> SheetLayout:
    return SheetLayout(WIDTH, HEIGHT, INTERLINE, systems)


def _placed(boxes: tuple[MeasureBox, ...]) -> list[tuple[int, int]]:
    return [(box.measure, box.page) for box in boxes]


def test_chaque_mesure_est_cadree_sur_sa_page_avec_une_marge(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=3)
    layouts = {0: _sheet(_system(0, 2), _system(1, 1))}

    boxes = locate_measures(Excerpt((xml,), (0,)), xml, layouts, config=config)

    margin = config.located_measure_margin_interlines * INTERLINE
    assert _placed(boxes) == [(1, 1), (2, 1), (3, 1)]
    first, second, third = boxes
    assert first.x == pytest.approx(100 / WIDTH)
    assert first.width == pytest.approx(200 / WIDTH)
    assert first.y == pytest.approx((200 - margin) / HEIGHT)
    assert first.height == pytest.approx((80 + 2 * margin) / HEIGHT)
    assert second.x == pytest.approx(300 / WIDTH)
    assert third.y == pytest.approx((800 - margin) / HEIGHT)


def test_la_marge_ne_sort_pas_de_la_page(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=1)
    band = SystemLayout(((0.0, 1000.0),), (StaffBand(1, 5.0, 1990.0),))

    (box,) = locate_measures(Excerpt((xml,), (0,)), xml, {0: _sheet(band)}, config=config)

    assert (box.x, box.y, box.width, box.height) == (0.0, 0.0, 1.0, 1.0)


def test_les_pages_de_la_partie_et_ses_mouvements_se_suivent(config: PipelineConfig) -> None:
    first, second = build_score_xml(measures=2), build_score_xml(measures=1)
    merged = build_score_xml(measures=3)  # les mouvements réunis par `validate`
    layouts = {4: _sheet(_system(0, 2)), 5: _sheet(_system(0, 1)), 6: _sheet(_system(0, 5))}

    boxes = locate_measures(Excerpt((first, second), (4, 5)), merged, layouts, config=config)

    assert _placed(boxes) == [(1, 1), (2, 1), (3, 2)]


def test_l_instrument_d_un_conducteur_est_cadre_sur_ses_portees(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=1)
    layouts = {0: _sheet(_system(0, 1, parts=(1, 2)))}

    (whole,) = locate_measures(Excerpt((xml,), (0,)), xml, layouts, config=config)
    (second,) = locate_measures(Excerpt((xml,), (0,), part=2), xml, layouts, config=config)

    margin = config.located_measure_margin_interlines * INTERLINE
    assert whole.y == pytest.approx((200 - margin) / HEIGHT)
    assert whole.height == pytest.approx((150 + 80 + 2 * margin) / HEIGHT)
    assert second.y == pytest.approx((350 - margin) / HEIGHT)
    assert second.height == pytest.approx((80 + 2 * margin) / HEIGHT)


def test_un_systeme_sans_les_portees_de_l_instrument_est_cadre_en_entier(
    config: PipelineConfig,
) -> None:
    xml = build_score_xml(measures=1)
    layouts = {0: _sheet(_system(0, 1, parts=(1,)))}

    (box,) = locate_measures(Excerpt((xml,), (0,), part=3), xml, layouts, config=config)

    assert box.y == pytest.approx(
        (200 - config.located_measure_margin_interlines * INTERLINE) / HEIGHT
    )


@pytest.mark.parametrize(
    "layouts",
    [
        {0: _sheet(_system(0, 2))},  # Audiveris a vu deux mesures, le MusicXML en a trois
        {1: _sheet(_system(0, 3))},  # page sans projet Audiveris
        {},
    ],
)
def test_sans_correspondance_certaine_aucune_mesure_n_est_cadree(
    config: PipelineConfig, layouts: dict[int, SheetLayout]
) -> None:
    xml = build_score_xml(measures=3)
    assert locate_measures(Excerpt((xml,), (0,)), xml, layouts, config=config) == ()


def test_sans_page_originale_aucune_mesure_n_est_cadree(config: PipelineConfig) -> None:
    xml = build_score_xml(measures=1)
    assert (
        locate_measures(Excerpt((xml,), ()), xml, {0: _sheet(_system(0, 1))}, config=config) == ()
    )
