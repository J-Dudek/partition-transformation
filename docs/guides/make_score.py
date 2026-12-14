"""Morceau de démonstration du domaine public (traditionnel) : « When the Saints Go Marching In »,
partie de clarinette Sib 1, juste (l'original) et telle qu'une reconnaissance fautive la lirait
(mesure 10 trop courte, mesure 22 trop longue). Gravure A5 par le worker local."""

import json
import re
import sys
from pathlib import Path

from music21 import (
    articulations,
    bar,
    clef,
    dynamics,
    expressions,
    metadata,
    meter,
    note,
    stream,
)

OUT = Path(sys.argv[1])
TITLE = "When the Saints Go Marching In"

# (hauteur ou "r", durée en noires) par mesure
SAINTS = [
    [("r", 1), ("C5", 1), ("E5", 1), ("F5", 1)],
    [("G5", 4)],
    [("r", 1), ("C5", 1), ("E5", 1), ("F5", 1)],
    [("G5", 4)],
    [("r", 1), ("C5", 1), ("E5", 1), ("F5", 1)],
    [("G5", 2), ("E5", 2)],
    [("C5", 2), ("E5", 2)],
    [("D5", 4)],
    [("r", 1), ("E5", 1), ("E5", 1), ("D5", 1)],
    [("C5", 3), ("C5", 1)],
    [("E5", 2), ("G5", 1), ("G5", 1)],
    [("F5", 4)],
    [("r", 1), ("E5", 1), ("F5", 1), ("G5", 1)],
    [("E5", 2), ("C5", 2)],
    [("D5", 3), ("C5", 1)],
    [("C5", 4)],
    [("r", 1), ("C5", 0.5), ("D5", 0.5), ("E5", 1), ("F5", 1)],
    [("G5", 3), ("r", 1)],
    [("r", 1), ("C5", 0.5), ("D5", 0.5), ("E5", 1), ("F5", 1)],
    [("G5", 3), ("r", 1)],
    [("r", 1), ("C5", 1), ("E5", 1), ("F5", 1)],
    [("G5", 1), ("A5", 1), ("G5", 1), ("E5", 1)],
    [("C5", 1), ("D5", 1), ("E5", 1), ("C5", 1)],
    [("D5", 3), ("r", 1)],
    [("r", 1), ("E5", 0.5), ("E5", 0.5), ("E5", 1), ("D5", 1)],
    [("C5", 2), ("C5", 1), ("C5", 1)],
    [("E5", 1), ("G5", 1), ("A5", 1), ("G5", 1)],
    [("F5", 3), ("r", 1)],
    [("r", 1), ("E5", 1), ("F5", 1), ("G5", 1)],
    [("E5", 1), ("G5", 1), ("C5", 1), ("E5", 1)],
    [("D5", 2), ("G4", 2)],
    [("C5", 4)],
]

# lecture fautive : la dernière noire de la mesure 10 perdue, une blanche lue en mesure 22
MISREAD = {
    10: [("C5", 3)],
    22: [("G5", 1), ("A5", 1), ("G5", 2), ("E5", 1)],
}

DYNAMICS = {1: "mf", 17: "f", 29: "ff"}
ACCENTS = {2, 4, 18, 20, 32}


def score(measures: list[list[tuple[str, float]]]) -> stream.Score:
    part = stream.Part()
    part.partName = "Clarinette Sib 1"
    for number, content in enumerate(measures, start=1):
        measure = stream.Measure(number=number)
        if number == 1:
            measure.append(clef.TrebleClef())
            measure.append(meter.TimeSignature("4/4"))
        if number in DYNAMICS:
            measure.insert(0, dynamics.Dynamic(DYNAMICS[number]))
        for pitch, length in content:
            element = (
                note.Rest(quarterLength=length)
                if pitch == "r"
                else note.Note(pitch, quarterLength=length)
            )
            if number in ACCENTS and isinstance(element, note.Note):
                element.articulations.append(articulations.Accent())
            if number == len(measures):
                element.expressions.append(expressions.Fermata())
            measure.append(element)
        if number == len(measures):
            measure.rightBarline = bar.Barline("final")
        part.append(measure)
    result = stream.Score([part])
    result.metadata = metadata.Metadata(title=TITLE, composer="Traditionnel")
    return result


OUT.mkdir(parents=True, exist_ok=True)
score(SAINTS).write("musicxml", OUT / "saints-original.musicxml")
misread = [
    MISREAD.get(number, content) for number, content in enumerate(SAINTS, start=1)
]
score(misread).write("musicxml", OUT / "saints-lu.musicxml")
# music21 comble la mesure trop courte d'un silence caché : la lecture fautive n'en a pas
lu = (OUT / "saints-lu.musicxml").read_text()
lu = re.sub(
    r'<note print-object="no" print-spacing="yes">.*?</note>', "", lu, flags=re.DOTALL
)
(OUT / "saints-lu.musicxml").write_text(lu)

from pipeline.process import correct
from pipeline.render_pdf import PageHeader

header = PageHeader(TITLE, "Clarinette Sib 1", "Traditionnel", None)
for name in ("lu", "original"):
    data = (OUT / f"saints-{name}.musicxml").read_bytes()
    correction = correct(data, header)
    (OUT / f"partie-{name}.musicxml").write_text(correction.musicxml)
    for engraving in correction.engravings:
        (OUT / f"{name}-{engraving.orientation.value}.pdf").write_bytes(engraving.pdf)
    (OUT / f"{name}.json").write_text(
        json.dumps(
            {
                "issues": [
                    {
                        "severity": i.severity,
                        "code": i.code,
                        "message": i.message,
                        "measure": i.measure,
                        "part": i.part,
                    }
                    for i in correction.issues
                ],
                "needsReview": correction.needs_review,
                "engravings": {
                    e.orientation.value: {
                        "pageCount": e.page_count,
                        "staffHeightMm": round(e.staff_height_mm, 1),
                    }
                    for e in correction.engravings
                },
            },
            ensure_ascii=False,
            indent=1,
        )
    )
    print(name, json.loads((OUT / f"{name}.json").read_text()))
