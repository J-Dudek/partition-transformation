"""Étape `collate` : combine les exemplaires d'une partie imprimée plusieurs fois.

Un jeu d'éditeur imprime parfois chaque partie deux fois par feuille (voir `split`) ; Audiveris
ne lit pas les deux exemplaires de la même façon. Le mieux reconnu sert de base ; chacune de ses
mesures signalées par le contrôle est remplacée par la même mesure du premier autre exemplaire
où rien n'est signalé. Le résultat est contrôlé de nouveau.

Les exemplaires ne se combinent que s'ils sont alignés : une seule partie chacun, autant de
mesures, et la même musique dans la plupart des mesures lues sans anomalie par les deux
(`min_copy_agreement`). Sinon la base est gardée telle quelle.
"""

import dataclasses
from collections.abc import Sequence

from music21 import stream

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.musicxml import (
    export_score,
    measure_content,
    measures_in,
    parse_score,
    replace_measure_content,
)
from pipeline.validate import Issue, Severity, ValidationReport, validate


def collate(
    copies: Sequence[ValidationReport], *, config: PipelineConfig = DEFAULT_CONFIG
) -> ValidationReport:
    """`copies` : exemplaires contrôlés d'une même partie, le mieux reconnu d'abord."""
    base, *others = copies
    if not others or not _same_shape(copies):
        return base
    scores = [parse_score(copy.musicxml) for copy in copies]
    columns = [measures_in(score.parts[0]) for score in scores]
    flagged = [_flagged(copy) for copy in copies]
    if not all(
        _aligned(columns[0], column, flagged[0] | flags, config)
        for column, flags in zip(columns[1:], flagged[1:], strict=True)
    ):
        return base

    borrowed: list[int] = []
    for number, measure in enumerate(columns[0], start=1):
        if number not in flagged[0]:
            continue
        donor = next(
            (
                column[number - 1]
                for column, flags in zip(columns[1:], flagged[1:], strict=True)
                if number not in flags
            ),
            None,
        )
        if donor is not None:
            replace_measure_content(scores[0], measure, donor)
            borrowed.append(number)
    if not borrowed:
        return base

    report = validate([export_score(scores[0])], config=config)
    return dataclasses.replace(report, issues=(_borrowed_issue(borrowed), *report.issues))


def _same_shape(copies: Sequence[ValidationReport]) -> bool:
    """Une seule partie par exemplaire, et autant de mesures dans chacun."""
    return all(copy.part_count == 1 for copy in copies) and (
        len({copy.measure_count for copy in copies}) == 1
    )


def _flagged(copy: ValidationReport) -> set[int]:
    """Mesures signalées par le contrôle, numérotées à partir de 1 comme après `split`."""
    return {issue.measure for issue in copy.issues if issue.measure is not None}


def _aligned(
    base: Sequence[stream.Measure],
    other: Sequence[stream.Measure],
    flagged: set[int],
    config: PipelineConfig,
) -> bool:
    """Les deux exemplaires jouent la même musique là où ni l'un ni l'autre n'est signalé."""
    compared = [
        measure_content(mine) == measure_content(theirs)
        for number, (mine, theirs) in enumerate(zip(base, other, strict=True), start=1)
        if number not in flagged
    ]
    return bool(compared) and sum(compared) / len(compared) >= config.min_copy_agreement


def _borrowed_issue(numbers: Sequence[int]) -> Issue:
    listed = ", ".join(map(str, numbers[:-1])) + (" et " if len(numbers) > 1 else "")
    listed += str(numbers[-1])
    message = (
        f"Mesures {listed} reprises d'un autre exemplaire imprimé de la partie, où elles sont "
        "mieux lues."
        if len(numbers) > 1
        else f"Mesure {listed} reprise d'un autre exemplaire imprimé de la partie, où elle est "
        "mieux lue."
    )
    return Issue(Severity.WARNING, "exemplaires-combines", message)
