"""Textes imprimés sur les pages (crédits MusicXML) : titre, compositeur, nom de la partie…

Audiveris range dans les crédits les textes lus hors des portées, avec leur page et la taille de
leurs caractères. Il y range aussi les numéros de mesure et de page, qui sont écartés ici. Le
rôle d'une personne se lit dans le texte (« arranged by X ») plutôt que dans le type deviné.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from xml.etree import ElementTree

from pipeline.instruments import find_instrument, normalize

_NUMBERS_ONLY = re.compile(r"^[\d\s/.,:\-–]+$")
COMPOSER = "composer"
ARRANGER = "arranger"
LYRICIST = "lyricist"
_ROLE_WORDS = (  # cherchés dans l'ordre, dans le texte normalisé (minuscules, sans accents)
    (ARRANGER, ("arrang", "orchestr", "adapt", "transcri", "harmoni")),
    (COMPOSER, ("music", "musique", "compos", "written", "ecrit")),
    (LYRICIST, ("lyric", "words", "paroles", "texte")),
)
_ARR = re.compile(r"\barr\b\.?\s*(?P<name>.*)$", re.IGNORECASE)
"""« arr. P. Martin », « Trad. arr. P. Martin »."""
_ROLE_THEN_NAME = re.compile(
    r"^(?P<role>.*?)\s*(?:\b(?P<word>by|par|de)\b|:)\s*(?P<name>.*)$", re.IGNORECASE
)
"""« Music by X », « Musique de X », « Arrangement : X »."""


@dataclass(frozen=True)
class Credit:
    page: int
    """Page du document, à partir de 1."""
    kind: str | None
    """Rôle donné par Audiveris (`credit-type`) : « title », « composer »… souvent absent."""
    text: str
    size: float
    """Taille des caractères ; 0 si elle n'est pas donnée."""


def read_credits(root: ElementTree.Element) -> tuple[Credit, ...]:
    """Textes de toutes les pages du document, dans l'ordre, hors numéros lus par l'OCR."""
    found: list[Credit] = []
    for credit in root.iterfind("credit"):
        kind = clean(credit.findtext("credit-type"))
        for words in credit.iterfind("credit-words"):
            text = clean(words.text)
            if text and not _NUMBERS_ONLY.match(text):
                size = _font_size(words.get("font-size"))
                found.append(Credit(credit_page(credit), kind, text, size))
    return tuple(found)


@dataclass(frozen=True)
class Person:
    """Personne nommée sur la page."""

    role: str | None
    """`COMPOSER`, `ARRANGER`, `LYRICIST`, un autre type donné par la reconnaissance ou None
    (« percussion by X »)."""
    name: str
    stated: bool
    """Rôle écrit sur la page (« arranged by X »), plutôt que deviné par la reconnaissance."""


def people(lines: Sequence[tuple[str | None, str]]) -> list[Person]:
    """Personnes nommées dans des lignes lues sur la page, (type deviné, texte) dans l'ordre.

    « Music by X », « Musique de X », « arr. X », « arranged by X » donnent le rôle de X ; une
    ligne qui s'arrête au « by » (« Words and Music by ») a son nom sur la ligne suivante de même
    type. Les autres lignes gardent le type deviné par la reconnaissance, qui range souvent
    toutes les lignes en compositeur.
    """
    found: list[Person] = []
    names_below: set[int] = set()
    for index, (kind, text) in enumerate(lines):
        if index in names_below:
            continue
        stated = _stated_role(text)
        if stated is None:
            found.append(Person(kind, text, stated=False))
            continue
        role, name = stated
        if not name and (below := _name_below(lines, index)) is not None:
            names_below.add(below)
            name = lines[below][1]
        if name := clean(name):
            found.append(Person(role, _name_case(name), stated=True))
    return found


def _name_case(name: str) -> str:
    """« JAY DAWSON », ou « jAY DAWSON » mal lu, devient « Jay Dawson »."""
    letters = [char for char in name if char.isalpha()]
    capitals = sum(char.isupper() for char in letters)
    return name.title() if capitals > len(letters) / 2 else name


def _stated_role(text: str) -> tuple[str | None, str] | None:
    """Rôle écrit dans la ligne et nom qui le suit (vide en fin de ligne), ou None si la ligne
    n'en écrit pas. Un rôle inconnu (« percussion by X ») est None."""
    if (arranged := _ARR.search(text)) is not None:
        return ARRANGER, arranged["name"]
    match = _ROLE_THEN_NAME.match(text)
    if match is None:
        return None
    words = normalize(match["role"])
    role = next((role for role, keys in _ROLE_WORDS if any(key in words for key in keys)), None)
    if role is None and (match["word"] or "").casefold() != "by":
        return None  # « Marche de la Fanfare », « Jean de La Fontaine »
    return role, match["name"]


def _name_below(lines: Sequence[tuple[str | None, str]], index: int) -> int | None:
    """Ligne suivante du même type que `index`, si elle ne nomme pas elle-même un rôle."""
    kind = lines[index][0]
    if kind is None:
        return None
    below = next((i for i in range(index + 1, len(lines)) if lines[i][0] == kind), None)
    return below if below is not None and _stated_role(lines[below][1]) is None else None


def credit_page(credit: ElementTree.Element) -> int:
    """Page d'un élément `<credit>` : la première s'il ne la précise pas."""
    try:
        return max(1, int(credit.get("page") or 1))
    except ValueError:
        return 1


def names_instrument(text: str) -> bool:
    return find_instrument(text) is not None


def printed_part_name(credits: Iterable[Credit]) -> str | None:
    """Nom de la partie imprimé sur la page : premier texte qui nomme un instrument (Audiveris
    le classe souvent en compositeur ou en parolier)."""
    return next((credit.text for credit in credits if names_instrument(credit.text)), None)


def clean(text: str | None) -> str | None:
    """Texte sans espaces superflus ; None s'il est vide."""
    if text is None:
        return None
    collapsed = " ".join(text.split())
    return collapsed or None


def _font_size(value: str | None) -> float:
    try:
        return float(value) if value else 0.0
    except ValueError:
        return 0.0
