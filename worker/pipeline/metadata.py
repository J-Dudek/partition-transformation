"""Étape `metadata` : titre, compositeur, instrument et pupitre de la partie.

Les informations saisies au dépôt priment ; à défaut, elles sont lues dans le MusicXML
(titre de l'œuvre, crédits de la page, nom de la partie), puis dans le nom du fichier.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import PurePath
from xml.etree import ElementTree

from pipeline.errors import MetadataError
from pipeline.instruments import Instrument, find_instrument, get_instrument, parse_pupitre
from pipeline.musicxml import (
    MusicXmlReadError,
    export_score,
    parse_score,
    remove_in_place,
    text_expressions,
)

DEFAULT_TITLE = "Sans titre"
DEFAULT_PART_LABEL = "Partie"

AUDIVERIS_DEFAULT_PART_NAMES = frozenset({"Voice", "Piano", "NoName"})
"""Noms donnés par Audiveris aux parties dont il n'a pas lu le nom (`LogicalPart`)."""

_NUMBERS_ONLY = re.compile(r"^[\d\s/.,:\-–]+$")


@dataclass(frozen=True)
class MetadataOverrides:
    """Informations saisies par le musicien lors du dépôt."""

    title: str | None = None
    composer: str | None = None
    arranger: str | None = None
    instrument: str | None = None
    """Clé d'instrument du catalogue (`pipeline.instruments`)."""
    pupitre: int | None = None


@dataclass(frozen=True)
class ScoreMetadata:
    title: str
    composer: str | None
    arranger: str | None
    part_name: str | None
    """Nom de la partie tel que reconnu dans la partition."""
    instrument: Instrument | None
    pupitre: int | None

    @property
    def part_label(self) -> str:
        """Libellé imprimé dans l'en-tête : « Trompette Sib 2 »."""
        if self.instrument is None:
            return self.part_name or DEFAULT_PART_LABEL
        if self.pupitre is None:
            return self.instrument.name
        return f"{self.instrument.name} {self.pupitre}"


def extract_metadata(
    musicxml: str,
    *,
    overrides: MetadataOverrides | None = None,
    document_title: str | None = None,
    filename: str | None = None,
) -> ScoreMetadata:
    """Métadonnées de la partie : la saisie du musicien d'abord, puis ce qui est lu sur la page.

    À défaut de titre sur la page, on prend celui des propriétés du PDF (`document_title`),
    puis le nom du fichier.
    """
    given = overrides or MetadataOverrides()
    try:
        root = ElementTree.fromstring(musicxml)
    except ElementTree.ParseError as error:
        raise MetadataError("La partition reconnue est illisible.") from error

    credits = _credits(root)
    part_name = _part_name(root) or _printed_instrument(credits)
    title = (
        _clean(given.title)
        or _clean(root.findtext("work/work-title"))
        or _clean(root.findtext("movement-title"))
        or _first(credit.text for credit in credits if credit.kind == "title")
        or _largest_credit(credits)
        or _clean(document_title)
        or _title_from_filename(filename)
        or DEFAULT_TITLE
    )
    return ScoreMetadata(
        title=title,
        composer=_clean(given.composer) or _person(root, credits, "composer"),
        arranger=_clean(given.arranger) or _person(root, credits, "arranger"),
        part_name=part_name,
        instrument=_instrument(given.instrument, part_name),
        pupitre=given.pupitre if given.pupitre is not None else parse_pupitre(part_name or ""),
    )


def _instrument(key: str | None, part_name: str | None) -> Instrument | None:
    if key is not None:
        try:
            return get_instrument(key)
        except KeyError as error:
            raise MetadataError(f"Instrument inconnu : « {key} ».") from error
    return find_instrument(part_name) if part_name else None


@dataclass(frozen=True)
class _Credit:
    kind: str | None
    text: str
    size: float


def _credits(root: ElementTree.Element) -> list[_Credit]:
    """Textes de la première page, hors numéros (de mesure, de page) lus par l'OCR."""
    found: list[_Credit] = []
    for credit in root.iterfind("credit"):
        if credit.get("page", "1") != "1":
            continue
        kind = _clean(credit.findtext("credit-type"))
        for words in credit.iterfind("credit-words"):
            text = _clean(words.text)
            if text and not _NUMBERS_ONLY.match(text):
                found.append(_Credit(kind, text, _font_size(words.get("font-size"))))
    return found


def _part_name(root: ElementTree.Element) -> str | None:
    name = _clean(root.findtext("part-list/score-part/part-name"))
    return None if name in AUDIVERIS_DEFAULT_PART_NAMES else name


def _printed_instrument(credits: list[_Credit]) -> str | None:
    """Nom d'instrument imprimé sur la page (Audiveris le classe souvent en compositeur)."""
    return _first(credit.text for credit in credits if _names_instrument(credit.text))


def _person(root: ElementTree.Element, credits: list[_Credit], kind: str) -> str | None:
    """Compositeur ou arrangeur : premier candidat qui n'est pas un nom d'instrument."""
    creators = (
        _clean(creator.text)
        for creator in root.iterfind("identification/creator")
        if creator.get("type") == kind
    )
    typed = (credit.text for credit in credits if credit.kind == kind)
    return _first(text for text in (*creators, *typed) if text and not _names_instrument(text))


def _largest_credit(credits: list[_Credit]) -> str | None:
    """Texte non typé écrit en plus gros caractères : le titre, le plus souvent."""
    untyped = [c for c in credits if c.kind is None and not _names_instrument(c.text)]
    return max(untyped, key=lambda credit: credit.size).text if untyped else None


def _names_instrument(text: str) -> bool:
    return find_instrument(text) is not None


def _first(texts: Iterable[str | None]) -> str | None:
    return next((text for text in texts if text), None)


def _font_size(value: str | None) -> float:
    try:
        return float(value) if value else 0.0
    except ValueError:
        return 0.0


def _title_from_filename(filename: str | None) -> str | None:
    if not filename:
        return None
    stem = _clean(re.sub(r"[_\-]+", " ", PurePath(filename).stem))
    return stem[0].upper() + stem[1:] if stem else None


def _clean(text: str | None) -> str | None:
    if text is None:
        return None
    collapsed = " ".join(text.split())
    return collapsed or None


def drop_title_echo(musicxml: str, title: str) -> str:
    """Retire le titre lu par erreur comme un texte posé sur la portée.

    Audiveris prend parfois le titre de la page pour une indication de jeu (`<words>`) : il
    serait alors gravé une seconde fois au-dessus d'une mesure. Seul un texte identique au
    titre (casse et espaces ignorés) est retiré ; le document est rendu tel quel sinon.
    """
    wanted = _normalized(title)
    if not wanted:
        return musicxml
    try:
        score = parse_score(musicxml)
    except MusicXmlReadError:
        return musicxml
    echoes = [text for text in text_expressions(score) if _normalized(text.content) == wanted]
    if not echoes:
        return musicxml
    for text in echoes:
        remove_in_place(score, text)
    return export_score(score)


def _normalized(text: object) -> str:
    return " ".join(str(text or "").split()).casefold()
