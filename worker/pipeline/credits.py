"""Textes imprimés sur les pages (crédits MusicXML) : titre, compositeur, nom de la partie…

Audiveris range dans les crédits les textes lus hors des portées, avec leur page et la taille de
leurs caractères. Il y range aussi les numéros de mesure et de page, qui sont écartés ici.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from xml.etree import ElementTree

from pipeline.instruments import find_instrument

_NUMBERS_ONLY = re.compile(r"^[\d\s/.,:\-–]+$")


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
