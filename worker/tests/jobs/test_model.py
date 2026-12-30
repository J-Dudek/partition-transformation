import json
import uuid

from jobs.contracts import JOB_RESULT_EXAMPLE
from jobs.model import (
    Json,
    describe_correction,
    describe_engravings,
    describe_result,
    header_from_metadata,
    parse_layouts,
    part_job_id,
)
from pipeline.config import Orientation
from pipeline.instruments import get_instrument
from pipeline.layout import LayoutSettings
from pipeline.locate import MeasureBox
from pipeline.metadata import ScoreMetadata
from pipeline.process import Correction, Engraving, PartResult
from pipeline.render_pdf import PageHeader
from pipeline.validate import Issue, Severity
from tests.repository import CONTRACTS


def _part(instrument: str | None = "trompette-sib") -> PartResult:
    return PartResult(
        engravings=(
            Engraving(Orientation.PORTRAIT, b"%PDF vertical", 2, 7.03456),
            Engraving(Orientation.LANDSCAPE, b"%PDF horizontal", 3, 6.50789),
        ),
        musicxml="<score-partwise/>",
        metadata=ScoreMetadata(
            title="Marche",
            composer="Anonyme",
            arranger=None,
            part_name="Trompette 2",
            instrument=get_instrument(instrument) if instrument else None,
            pupitre=2,
        ),
        issues=(Issue(Severity.WARNING, "duree-mesure", "Mesure 4 : …", 4, "Trompette 2"),),
        needs_review=False,
        transposition="P5",
        originals=(b"\xff\xd8 page 1", b"\xff\xd8 page 2"),
        measure_boxes=(MeasureBox(4, 2, 0.123456, 0.25, 0.2, 0.0612345),),
    )


def test_le_resultat_respecte_le_contrat_lu_par_l_api() -> None:
    """`contracts/job-result.example.json` est aussi lu par les tests de l'API."""
    example = json.loads((CONTRACTS / JOB_RESULT_EXAMPLE).read_text(encoding="utf-8"))
    assert json.loads(json.dumps(describe_result(_part(), skipped_pages=(0,)))) == example


def test_un_instrument_inconnu_est_decrit_par_null() -> None:
    metadata = describe_result(_part(instrument=None), skipped_pages=())["metadata"]
    assert isinstance(metadata, dict)
    assert metadata["instrument"] is None


def test_chaque_gravure_decrit_les_reglages_demandes() -> None:
    engraving = Engraving(
        Orientation.PORTRAIT,
        b"%PDF",
        2,
        7.0,
        LayoutSettings(staff_height_mm=7.0, measures_per_system=4),
    )
    assert describe_engravings([engraving]) == {
        "portrait": {
            "page_count": 2,
            "staff_height_mm": 7.0,
            "layout": {
                "staff_height_mm": 7.0,
                "system_spacing": None,
                "measures_per_system": 4,
                "single_page": False,
            },
        }
    }


def test_les_reglages_de_chaque_sens_se_relisent_depuis_la_base() -> None:
    stored: Json = {
        "portrait": {"staff_height_mm": 7.2, "system_spacing": 10, "measures_per_system": 4},
        "landscape": {"staff_height_mm": None, "system_spacing": None, "measures_per_system": None},
    }
    assert parse_layouts(stored) == {
        Orientation.PORTRAIT: LayoutSettings(7.2, 10, 4),
        Orientation.LANDSCAPE: LayoutSettings(),
    }


def test_un_reglage_absent_reste_automatique() -> None:
    assert parse_layouts(None) == {}
    assert parse_layouts({"landscape": {"single_page": True}}) == {
        Orientation.LANDSCAPE: LayoutSettings(single_page=True)
    }
    assert parse_layouts({"portrait": {"staff_height_mm": 7}}) == {
        Orientation.PORTRAIT: LayoutSettings(staff_height_mm=7.0)
    }


def test_une_correction_met_a_jour_le_controle_et_les_gravures_seulement() -> None:
    part = _part()
    correction = Correction(part.engravings, "<score-partwise/>", part.issues, needs_review=True)

    update = describe_correction(correction)

    described = describe_result(part, skipped_pages=())
    assert update == {
        "issues": described["issues"],
        "needs_review": True,
        "engravings": described["engravings"],
        "corrected": True,
    }


def test_l_en_tete_d_une_regravure_vient_du_traitement() -> None:
    metadata = describe_result(_part(), skipped_pages=(0,))["metadata"]
    assert header_from_metadata(metadata) == PageHeader("Marche", "Trompette Sib 2", "Anonyme")


def test_la_premiere_partie_d_un_fichier_reste_dans_son_job() -> None:
    job_id = uuid.uuid4()
    assert part_job_id(job_id, 1) == job_id


def test_chaque_partie_suivante_a_son_propre_job_stable_d_une_tentative_a_l_autre() -> None:
    job_id = uuid.uuid4()
    second, third = part_job_id(job_id, 2), part_job_id(job_id, 3)
    assert len({job_id, second, third}) == 3
    assert part_job_id(job_id, 2) == second
    assert part_job_id(uuid.uuid4(), 2) != second
