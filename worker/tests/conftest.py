import pytest

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from tests.builders import build_score_xml


@pytest.fixture
def config() -> PipelineConfig:
    return DEFAULT_CONFIG


@pytest.fixture(scope="session")
def short_part_xml() -> str:
    """Partie courte de trompette : tient sur une page A5 à taille maximale."""
    return build_score_xml(measures=8)


@pytest.fixture(scope="session")
def long_part_xml() -> str:
    """Partie longue : demande plusieurs pages A5 même à taille minimale."""
    pattern = (("C5", 0.5), ("D5", 0.5), ("E5", 0.25), ("F5", 0.25), ("G5", 0.5)) * 2 + (
        ("A5", 1.0),
    )
    return build_score_xml(measures=160, pattern=pattern, title="Grande marche")


@pytest.fixture(scope="session")
def concert_scale_xml() -> str:
    """Gamme de do majeur en ut avec une altération accidentelle (fa#)."""
    pattern = (("C4", 1.0), ("F#4", 1.0), ("F4", 1.0), ("B-4", 1.0))
    return build_score_xml(measures=2, pattern=pattern, part_names=("Flûte",))
