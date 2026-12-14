"""Étape `split` : découpe un fichier qui enchaîne plusieurs parties, une par instrument ou pupitre.

Audiveris rend une seule partition où les parties se suivent ; chaque page (ou demi-page, voir
`preprocess`) y garde ses textes. Une page commence une nouvelle partie si elle répète en grand
le titre du morceau (en-tête de partie) ou si elle nomme une autre partie ; sinon elle continue
la précédente. Une partie imprimée plusieurs fois (deux exemplaires par feuille) n'en fait
qu'une : ses exemplaires sont rendus ensemble, et `process` garde le mieux reconnu.

Le titre de référence est celui de la première page : un fichier qui enchaîne plusieurs morceaux
n'est découpé que là où le nom de la partie change.

Un conducteur (plusieurs instruments sur chaque système) donne ensuite une partie par instrument,
dans l'ordre de la partition, chacune avec les pages du conducteur. Un instrument muet sur ces
pages n'en donne pas. Des portées qui se relaient sans jamais jouer ensemble ne sont pas des
instruments différents mais une partie qu'Audiveris a coupée en deux (`validate` la réunit).
"""

import copy
import difflib
import itertools
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from xml.etree import ElementTree

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.credits import Credit, credit_page, names_instrument, printed_part_name, read_credits
from pipeline.instruments import find_instrument, normalize, parse_pupitre
from pipeline.musicxml import write_tree

# Éléments de <attributes> dans l'ordre du schéma MusicXML ; ceux qui valent jusqu'à nouvel
# ordre sont reportés au début d'une partie qui ne les réimprime pas.
_ATTRIBUTES_ORDER = (
    "divisions",
    "key",
    "time",
    "staves",
    "part-symbol",
    "instruments",
    "clef",
    "staff-details",
    "transpose",
    "directive",
    "measure-style",
)
_CARRIED = frozenset(_ATTRIBUTES_ORDER) - {"directive", "measure-style"}
_MUSIC = frozenset({"note", "backup", "forward"})

# Instrument (clé du catalogue) et pupitre imprimés sur la page
type _Label = tuple[str, int | None]


@dataclass(frozen=True)
class Excerpt:
    """Un exemplaire d'une partie : ses documents MusicXML, un par mouvement Audiveris touché."""

    movements: tuple[str, ...]
    sheets: tuple[int, ...]
    """Rangs de ses pages parmi toutes celles reconnues, à partir de 0 : ceux des images
    envoyées à Audiveris quand il en a rendu une page chacune."""
    part: int | None = None
    """Instrument d'un conducteur : rang de ses portées dans chaque système, à partir de 1 ;
    rien quand l'exemplaire occupe les systèmes entiers."""


@dataclass(frozen=True)
class DetectedPart:
    copies: tuple[Excerpt, ...]
    """Exemplaires de la partie, dans l'ordre du fichier ; un seul, le plus souvent."""


@dataclass(frozen=True)
class _Sheet:
    index: int
    """Rang parmi toutes les pages reconnues, à partir de 0."""
    movement: int
    page: int
    """Page dans le document de son mouvement, à partir de 1."""
    measures: range
    """Positions des mesures de la page dans chaque partie du document."""
    credits: tuple[Credit, ...]

    @property
    def label(self) -> _Label | None:
        name = printed_part_name(self.credits)
        instrument = find_instrument(name) if name else None
        if name is None or instrument is None:
            return None
        return instrument.key, parse_pupitre(name)


@dataclass
class _Part:
    label: _Label | None
    copies: list[list[_Sheet]] = field(default_factory=list[list[_Sheet]])


def split(
    movements: Sequence[str], *, config: PipelineConfig = DEFAULT_CONFIG
) -> tuple[DetectedPart, ...]:
    try:
        roots = [ElementTree.fromstring(document) for document in movements]
    except ElementTree.ParseError:  # `validate` signalera le document illisible
        return (DetectedPart((Excerpt(tuple(movements), ()),)),)
    sheets: list[_Sheet] = []
    for movement, root in enumerate(roots):
        sheets += _sheets(movement, root, first=len(sheets))
    parts = _parts(sheets, config)
    if len(parts) <= 1 and all(len(part.copies) == 1 for part in parts):
        whole = Excerpt(tuple(movements), tuple(sheet.index for sheet in sheets))
        detected = [DetectedPart((whole,))]
    else:
        detected = [
            DetectedPart(tuple(_excerpt(roots, pages) for pages in part.copies)) for part in parts
        ]
    return tuple(instrument for part in detected for instrument in _by_instrument(part))


def _by_instrument(part: DetectedPart) -> list[DetectedPart]:
    """Une partie par instrument d'un conducteur ; la partie telle quelle sinon (un seul
    instrument, des portées qui se relaient, ou plusieurs exemplaires)."""
    if len(part.copies) != 1:
        return [part]
    (excerpt,) = part.copies
    roots = [ElementTree.fromstring(document) for document in excerpt.movements]
    ids = [score_part.get("id") for score_part in roots[0].iter("score-part")]
    same_parts = all([p.get("id") for p in root.iter("score-part")] == ids for root in roots)
    if len(ids) < 2 or not same_parts or not _play_together(roots):
        return [part]
    return [
        DetectedPart(
            (Excerpt(tuple(_only(root, id_) for root in roots), excerpt.sheets, part=rank),)
        )
        for rank, id_ in enumerate(ids, start=1)
        if any(_sounds(measure) for root in roots for measure in _measures(root, id_))
    ]


def _play_together(roots: Sequence[ElementTree.Element]) -> bool:
    """Au moins deux parties ont des notes dans une même mesure."""
    for root in roots:
        columns = [part.findall("measure") for part in root.iterfind("part")]
        for row in itertools.zip_longest(*columns):
            if sum(1 for measure in row if measure is not None and _sounds(measure)) > 1:
                return True
    return False


def _measures(root: ElementTree.Element, part_id: str | None) -> list[ElementTree.Element]:
    return [
        measure
        for part in root.iterfind("part")
        if part.get("id") == part_id
        for measure in part.iterfind("measure")
    ]


def _sounds(measure: ElementTree.Element) -> bool:
    """La mesure contient au moins une note jouée (pas seulement des silences)."""
    return any(note.find("rest") is None for note in measure.iter("note"))


def _only(root: ElementTree.Element, part_id: str | None) -> str:
    """Document réduit à une partie du conducteur : ses mesures et les textes des pages."""
    document = copy.deepcopy(root)
    part_list = document.find("part-list")
    if part_list is not None:
        for entry in list(part_list):
            if entry.tag != "score-part" or entry.get("id") != part_id:
                part_list.remove(entry)
    for part in document.findall("part"):
        if part.get("id") != part_id:
            document.remove(part)
    return write_tree(document)


def _sheets(movement: int, root: ElementTree.Element, *, first: int) -> list[_Sheet]:
    """Pages du document, numérotées à partir de `first` : les mesures de chacune commencent
    par un saut de page."""
    first_part = root.find("part")
    measures = first_part.findall("measure") if first_part is not None else []
    starts = [index for index, measure in enumerate(measures) if index == 0 or _new_page(measure)]
    credits = read_credits(root)
    return [
        _Sheet(
            first + page - 1,
            movement,
            page,
            range(begin, end),
            tuple(credit for credit in credits if credit.page == page),
        )
        for page, (begin, end) in enumerate(itertools.pairwise([*starts, len(measures)]), start=1)
    ]


def _parts(sheets: Sequence[_Sheet], config: PipelineConfig) -> list[_Part]:
    title = _title(sheets[0]) if sheets else None
    parts: list[_Part] = []
    pages: list[_Sheet] = []
    label: _Label | None = None
    for sheet in sheets:
        if pages and not _starts_part(sheet, label, title, config):
            pages.append(sheet)
            continue
        pages, label = [sheet], sheet.label
        twin = next((part for part in parts if label is not None and part.label == label), None)
        if twin is None:
            twin = _Part(label)
            parts.append(twin)
        twin.copies.append(pages)
    return parts


def _title(sheet: _Sheet) -> Credit | None:
    """Plus grand texte de la première page, hors nom d'instrument : le titre du morceau."""
    return max(
        (credit for credit in _non_instrument(sheet.credits) if credit.size > 0),
        key=lambda credit: credit.size,
        default=None,
    )


def _starts_part(
    sheet: _Sheet, label: _Label | None, title: Credit | None, config: PipelineConfig
) -> bool:
    if title is not None and any(
        credit.size >= config.heading_size_ratio * title.size
        and _similar(credit.text, title.text, config)
        for credit in _non_instrument(sheet.credits)
    ):
        return True
    return sheet.label is not None and label is not None and sheet.label != label


def _non_instrument(credits: Iterable[Credit]) -> Iterable[Credit]:
    return (credit for credit in credits if not names_instrument(credit.text))


def _similar(text: str, other: str, config: PipelineConfig) -> bool:
    """Même texte malgré les erreurs de l'OCR (« BAD R0MANCE »)."""
    first, second = (normalize(value).replace(" ", "") for value in (text, other))
    return difflib.SequenceMatcher(None, first, second).ratio() >= config.heading_similarity


def _new_page(measure: ElementTree.Element) -> bool:
    return measure.find("print[@new-page='yes']") is not None


def _excerpt(roots: Sequence[ElementTree.Element], sheets: Sequence[_Sheet]) -> Excerpt:
    by_movement = itertools.groupby(sheets, key=lambda sheet: sheet.movement)
    return Excerpt(
        tuple(_extract(roots[movement], list(pages)) for movement, pages in by_movement),
        tuple(sheet.index for sheet in sheets),
    )


def _extract(root: ElementTree.Element, sheets: Sequence[_Sheet]) -> str:
    """Document réduit à des pages consécutives : leurs mesures et leurs textes, renumérotés."""
    first_page = sheets[0].page
    pages = {sheet.page for sheet in sheets}
    kept = range(sheets[0].measures.start, sheets[-1].measures.stop)
    document = copy.deepcopy(root)
    for credit in document.findall("credit"):
        page = credit_page(credit)
        if page in pages:
            credit.set("page", str(page - first_page + 1))
        else:
            document.remove(credit)
    for part in document.iterfind("part"):
        _keep_measures(part, kept)
    return write_tree(document)


def _keep_measures(part: ElementTree.Element, kept: range) -> None:
    measures = part.findall("measure")
    carried = _attributes_in_force(measures[: kept.start])
    for index, measure in enumerate(measures):
        if index not in kept:
            part.remove(measure)
    remaining = measures[kept.start : kept.stop]
    if not remaining:
        return
    _restore_attributes(remaining[0], carried)
    for printed in remaining[0].findall("print"):
        printed.attrib.pop("new-page", None)
        if not printed.attrib and len(printed) == 0:
            remaining[0].remove(printed)
    for number, measure in enumerate(remaining, start=1):
        measure.set("number", str(number))


def _attributes_in_force(
    measures: Iterable[ElementTree.Element],
) -> dict[tuple[str, str | None], ElementTree.Element]:
    """Division de la noire, armure, chiffrage, clés… en vigueur après ces mesures."""
    state: dict[tuple[str, str | None], ElementTree.Element] = {}
    for measure in measures:
        for attributes in measure.iterfind("attributes"):
            for element in attributes:
                if element.tag in _CARRIED:
                    state[element.tag, element.get("number")] = element
    return state


def _restore_attributes(
    measure: ElementTree.Element, carried: dict[tuple[str, str | None], ElementTree.Element]
) -> None:
    """Reporte au début de la mesure les attributs en vigueur qu'elle ne redonne pas."""
    if not carried:
        return
    attributes = _leading_attributes(measure)
    present = {(element.tag, element.get("number")) for element in attributes}
    for key, element in carried.items():
        if key not in present:
            attributes.append(copy.deepcopy(element))
    attributes[:] = sorted(attributes, key=lambda element: _ATTRIBUTES_ORDER.index(element.tag))


def _leading_attributes(measure: ElementTree.Element) -> ElementTree.Element:
    """Attributs du début de la mesure (avant toute note), créés au besoin après `<print>`."""
    for child in measure:
        if child.tag in _MUSIC:
            break
        if child.tag == "attributes":
            return child
    attributes = ElementTree.Element("attributes")
    leading = sum(1 for _ in itertools.takewhile(lambda child: child.tag == "print", measure))
    measure.insert(leading, attributes)
    return attributes
