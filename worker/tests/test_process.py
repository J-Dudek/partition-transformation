from collections.abc import Mapping, Sequence
from pathlib import Path

import numpy as np
import pytest

from pipeline.config import Orientation, PipelineConfig
from pipeline.errors import MetadataError, PreprocessError, TransposeError, ValidationError
from pipeline.layout import LayoutSettings, layout
from pipeline.metadata import MetadataOverrides
from pipeline.musicxml import measures_in, parse_score, text_expressions
from pipeline.omr import CommandResult, SheetLayout, StaffBand, SystemLayout
from pipeline.process import ProcessRequest, correct, engrave, process
from pipeline.render_pdf import PageHeader, render_pdf
from tests.builders import (
    Pattern,
    SheetSpec,
    StaffSpec,
    build_mxl,
    build_omr_project,
    build_part_set_xml,
    build_score_xml,
    decode_image,
    encode_image,
    encode_tiff,
    staff_image,
)
from tests.pdf import read_pages


class FakeAudiveris:
    def __init__(self, musicxml: str, layouts: Mapping[int, SheetLayout] | None = None) -> None:
        self.musicxml = musicxml
        self.layouts = layouts
        self.calls = 0

    def __call__(self, args: Sequence[str], *, timeout_s: float) -> CommandResult:
        self.calls += 1
        output = Path(args[args.index("-output") + 1])
        (output / "input.xml").write_text(self.musicxml, encoding="utf-8")
        if self.layouts is not None:
            (output / "input.omr").write_bytes(build_omr_project(self.layouts))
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

    (part,) = result.parts
    engraving = part.engraving(orientation)
    assert engraving.orientation is orientation
    pages = read_pages(engraving.pdf)
    assert len(pages) == engraving.page_count >= 1
    assert all(
        (page.width_pt, page.height_pt) == pytest.approx(size_pt, abs=0.01) for page in pages
    )
    text = pages[0].text
    assert "Marche de test" in text
    assert "Trompette Sib 1" in text
    assert part.metadata.part_label == "Trompette Sib 1"
    assert engraving.staff_height_mm >= config.min_staff_height_mm
    assert not part.needs_review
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

    (part,) = process(
        request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config
    ).parts

    assert part.metadata.title == "Marche de la Fanfare"
    assert text_expressions(parse_score(part.musicxml)) == []


def test_la_partie_est_gravee_en_vertical_puis_en_horizontal(
    tmp_path: Path, config: PipelineConfig
) -> None:
    request = ProcessRequest(data=_photo(StaffSpec()), filename="p.jpg")
    (part,) = process(
        request, workdir=tmp_path, runner=FakeAudiveris(build_score_xml()), config=config
    ).parts
    assert [engraving.orientation for engraving in part.engravings] == list(Orientation)


def test_la_partie_peut_etre_transposee_pour_un_autre_instrument(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_score_xml(measures=4, key_sharps=2, pattern=(("D5", 1.0),))
    request = ProcessRequest(
        data=_photo(StaffSpec()), overrides=MetadataOverrides(pupitre=2), target="saxophone-alto"
    )

    (part,) = process(
        request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config
    ).parts

    assert part.metadata.part_label == "Saxophone alto Mib 2"
    assert part.transposition == "P5"
    assert "<fifths>3</fifths>" in part.musicxml
    text = read_pages(part.engraving(Orientation.LANDSCAPE).pdf)[0].text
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

    (part,) = process(
        request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config
    ).parts

    assert part.needs_review
    assert any(issue.code == "duree-mesure" for issue in part.issues)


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
    (part,) = process(
        request, workdir=tmp_path, runner=FakeAudiveris(build_score_xml()), config=config
    ).parts
    assert all(engraving.layout == LayoutSettings() for engraving in part.engravings)


TITLE = "BAD MARCH"


def _part_start(label: str, *, measures: int = 4, broken_measures: Sequence[int] = ()) -> SheetSpec:
    """Première page d'une partie : titre du morceau et nom de la partie."""
    return SheetSpec(title=TITLE, label=label, measures=measures, broken_measures=broken_measures)


def test_un_fichier_de_plusieurs_parties_donne_une_partie_par_pupitre(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_part_set_xml(
        [
            _part_start("Clarinet 1", measures=6),
            SheetSpec(label="Clarinet 1 - 2", measures=4),
            _part_start("Clarinet 2", measures=5),
        ]
    )
    request = ProcessRequest(data=_photo(StaffSpec()), filename="bad march.pdf")

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert [part.metadata.part_label for part in result.parts] == [
        "Clarinette Sib 1",
        "Clarinette Sib 2",
    ]
    assert [len(measures_in(parse_score(part.musicxml).parts[0])) for part in result.parts] == [
        10,
        5,
    ]
    for part in result.parts:
        assert part.metadata.title == TITLE
        text = read_pages(part.engraving(Orientation.PORTRAIT).pdf)[0].text
        assert part.metadata.part_label in text


def test_le_mieux_reconnu_des_exemplaires_d_une_partie_est_garde(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_part_set_xml(
        [
            _part_start("Clarinet 1", broken_measures=[1, 2, 3]),
            _part_start("Clarinet 1"),
            _part_start("Clarinet 2"),
            _part_start("Clarinet 2", broken_measures=[2]),
        ]
    )
    request = ProcessRequest(data=_photo(StaffSpec()))

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert [part.metadata.part_label for part in result.parts] == [
        "Clarinette Sib 1",
        "Clarinette Sib 2",
    ]
    assert [part.issues for part in result.parts] == [(), ()]


def test_les_exemplaires_d_une_partie_se_completent_mesure_par_mesure(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_part_set_xml(
        [
            _part_start("Clarinet 1", broken_measures=[2]),
            _part_start("Clarinet 1", broken_measures=[3]),
        ]
    )
    request = ProcessRequest(data=_photo(StaffSpec()))

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    (part,) = result.parts
    assert [issue.code for issue in part.issues] == ["exemplaires-combines"]
    measures = measures_in(parse_score(part.musicxml).parts[0])
    assert [measure.highestTime for measure in measures] == [4.0] * 4


def test_un_conducteur_donne_une_partie_par_instrument_avec_sa_page_originale(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_score_xml(measures=4, part_names=("Trompette Sib 1", "Trombone"))
    request = ProcessRequest(data=_photo(StaffSpec()))

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert [part.metadata.part_label for part in result.parts] == ["Trompette Sib 1", "Trombone"]
    assert [len(part.originals) for part in result.parts] == [1, 1]
    for part in result.parts:
        assert len(parse_score(part.musicxml).parts) == 1


def test_les_mesures_de_chaque_instrument_sont_cadrees_sur_l_original(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_score_xml(measures=4, part_names=("Trompette Sib 1", "Trombone"))
    system = SystemLayout(
        measures=((100.0, 300.0), (300.0, 500.0), (500.0, 700.0), (700.0, 900.0)),
        staves=(StaffBand(1, 200.0, 280.0), StaffBand(2, 400.0, 480.0)),
    )
    audiveris = FakeAudiveris(recognized, {0: SheetLayout(1000, 1400, 20.0, (system,))})
    request = ProcessRequest(data=_photo(StaffSpec()))

    trumpet, trombone = process(request, workdir=tmp_path, runner=audiveris, config=config).parts

    assert [box.measure for box in trumpet.measure_boxes] == [1, 2, 3, 4]
    assert {box.page for box in trombone.measure_boxes} == {1}
    assert trombone.measure_boxes[0].y > trumpet.measure_boxes[0].y


def test_sans_projet_audiveris_aucune_mesure_n_est_cadree(
    tmp_path: Path, config: PipelineConfig
) -> None:
    request = ProcessRequest(data=_photo(StaffSpec()))
    result = process(
        request, workdir=tmp_path, runner=FakeAudiveris(build_score_xml()), config=config
    )
    assert [part.measure_boxes for part in result.parts] == [()]


HEADER = PageHeader("Marche", "Trompette Sib 2")


def test_une_partie_corrigee_est_controlee_et_regravee_sans_reconnaissance(
    config: PipelineConfig,
) -> None:
    corrected_xml = build_score_xml(measures=6)

    corrected = correct(build_mxl(corrected_xml), HEADER, config=config)

    assert [engraving.orientation for engraving in corrected.engravings] == list(Orientation)
    for engraving in corrected.engravings:
        text = " ".join(page.text for page in read_pages(engraving.pdf))
        assert "Marche" in text
        assert "Trompette Sib 2" in text
    assert corrected.issues == ()
    assert not corrected.needs_review
    assert len(measures_in(parse_score(corrected.musicxml).parts[0])) == 6


def test_une_partie_corrigee_garde_les_reglages_de_mise_en_page(config: PipelineConfig) -> None:
    settings = LayoutSettings(measures_per_system=2)
    corrected = correct(
        build_score_xml(measures=6).encode("utf-8"),
        HEADER,
        layouts={Orientation.PORTRAIT: settings},
        config=config,
    )
    assert corrected.engravings[0].layout == settings
    assert corrected.engravings[1].layout == LayoutSettings()


def test_une_correction_signale_ce_qui_reste_douteux(config: PipelineConfig) -> None:
    doubtful = build_score_xml(measures=4, overfull_measures=(3,))
    corrected = correct(doubtful.encode("utf-8"), HEADER, config=config)
    assert [issue.measure for issue in corrected.issues] == [3]


def test_une_correction_garde_l_accord_ecrit_par_le_musicien(config: PipelineConfig) -> None:
    # un accord de deux noires que la lecture aurait pris pour une croche mal lue
    chord: Pattern = (("F5", 2.0), ("A4+F5↓", 1.0), ("F5", 1.0))
    corrected = correct(
        build_score_xml(measures=8, measure_patterns={2: chord}).encode("utf-8"),
        HEADER,
        config=config,
    )
    assert corrected.issues == ()
    assert "<chord" in corrected.musicxml


def test_un_fichier_qui_n_est_pas_un_musicxml_est_explique(config: PipelineConfig) -> None:
    with pytest.raises(ValidationError, match=r"MusicXML \(\.musicxml ou \.mxl\)"):
        correct(b"%PDF-1.7 une partition imprimee", HEADER, config=config)


def _width(jpeg: bytes) -> int:
    return decode_image(jpeg).shape[1]


def test_chaque_partie_garde_les_pages_originales_de_l_exemplaire_retenu(
    tmp_path: Path, config: PipelineConfig
) -> None:
    widths = (1000, 1100, 1200)  # pour reconnaître chaque page
    scan = encode_tiff([staff_image(StaffSpec(width=width)) for width in widths])
    recognized = build_part_set_xml(
        [
            _part_start("Clarinet 1", broken_measures=[1, 2, 3]),
            _part_start("Clarinet 1"),  # exemplaire retenu
            _part_start("Clarinet 2"),
        ]
    )
    request = ProcessRequest(data=scan)

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert [[_width(page) for page in part.originals] for part in result.parts] == [
        [1100],
        [1200],
    ]


def test_sans_une_page_reconnue_par_image_les_originaux_ne_sont_pas_gardes(
    tmp_path: Path, config: PipelineConfig
) -> None:
    # Audiveris a rendu deux pages pour une seule image : impossible de les apparier
    recognized = build_part_set_xml([_part_start("Clarinet 1"), _part_start("Clarinet 2")])
    request = ProcessRequest(data=_photo(StaffSpec()))

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert [part.originals for part in result.parts] == [(), ()]


def test_le_pupitre_saisi_ne_vaut_que_pour_une_partie_seule(
    tmp_path: Path, config: PipelineConfig
) -> None:
    recognized = build_part_set_xml([_part_start("Clarinet 1"), _part_start("Clarinet 2")])
    request = ProcessRequest(
        data=_photo(StaffSpec()),
        overrides=MetadataOverrides(title="Bad Romance", instrument="clarinette-sib", pupitre=3),
        target="saxophone-alto",
    )

    result = process(request, workdir=tmp_path, runner=FakeAudiveris(recognized), config=config)

    assert [part.metadata.part_label for part in result.parts] == [
        "Saxophone alto Mib 1",
        "Saxophone alto Mib 2",
    ]
    assert all(part.metadata.title == "Bad Romance" for part in result.parts)
    assert all(part.transposition is not None for part in result.parts)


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
