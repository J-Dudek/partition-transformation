"""Cache de démarrage de la JVM d'Audiveris, préparé à la construction de l'image du worker.

Java 25 enregistre dans un cache AOT les classes qu'Audiveris charge et lie pendant un
traitement (`-XX:AOTCacheOutput`) ; chaque lancement suivant les y reprend (`-XX:AOTCache`) et
démarre plus vite. Le traitement d'entraînement est celui d'un dépôt, sur une partie gravée pour
l'occasion : titrée, pour la lecture des textes, et sur deux pages, pour l'enchaînement des
feuilles.

    JAVA_TOOL_OPTIONS=-XX:AOTCacheOutput=audiveris.aot python -m jobs.audiveris_cache
"""

import logging
from functools import partial

from jobs.main import run_pipeline
from jobs.runner import Processor, temporary_workdir
from pipeline.config import DEFAULT_CONFIG
from pipeline.layout import layout
from pipeline.process import ProcessRequest, ProcessResult
from pipeline.render_pdf import PageHeader, render_pdf

logger = logging.getLogger("jobs")

TITLE = "Partie d'entraînement"
PART_LABEL = "Trompette Sib 1"
MEASURES = 64
"""Deux pages A5 bien remplies."""

_DIVISIONS = 2  # par noire
_MEASURE = (
    ("C", 5, "quarter", 2, None),
    ("E", 5, "eighth", 1, "begin"),
    ("D", 5, "eighth", 1, "end"),
    ("G", 4, "half", 4, None),
)
"""Une mesure à 4/4 : hauteur, octave, figure, durée en divisions, ligature."""

_ATTRIBUTES = (
    f"<attributes><divisions>{_DIVISIONS}</divisions><key><fifths>0</fifths></key>"
    "<time><beats>4</beats><beat-type>4</beat-type></time>"
    "<clef><sign>G</sign><line>2</line></clef></attributes>"
)

_PIPELINE: Processor = partial(run_pipeline, config=DEFAULT_CONFIG)


def training_score() -> bytes:
    """Partie imprimée en A5 comme celles que reçoit le worker."""
    engraved = layout(_part_xml(), config=DEFAULT_CONFIG)
    return render_pdf(engraved, PageHeader(TITLE, PART_LABEL), config=DEFAULT_CONFIG).data


def train(processor: Processor = _PIPELINE) -> ProcessResult:
    with temporary_workdir() as workdir:
        return processor(ProcessRequest(training_score(), filename="entrainement.pdf"), workdir)


def _part_xml() -> str:
    measures = "".join(
        f'<measure number="{number}">{_ATTRIBUTES if number == 1 else ""}{_notes()}</measure>'
        for number in range(1, MEASURES + 1)
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">'
        f'<part-list><score-part id="P1"><part-name>{PART_LABEL}</part-name></score-part>'
        f'</part-list><part id="P1">{measures}</part></score-partwise>'
    )


def _notes() -> str:
    return "".join(
        f"<note><pitch><step>{step}</step><octave>{octave}</octave></pitch>"
        f"<duration>{duration}</duration><type>{kind}</type>"
        + (f'<beam number="1">{beam}</beam>' if beam else "")
        + "</note>"
        for step, octave, kind, duration, beam in _MEASURE
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    result = train()
    logger.info("cache d'Audiveris entraîné : %d partie(s) reconnue(s)", len(result.parts))
