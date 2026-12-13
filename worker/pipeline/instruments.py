"""Catalogue des instruments de l'orchestre : tonalité, transposition et clé de lecture."""

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

Clef = Literal["sol", "fa", "percussion"]


@dataclass(frozen=True)
class Instrument:
    key: str
    """Identifiant stable, partagé avec l'API et l'interface."""
    name: str
    tonality: str
    """Ut, Sib, Mib ou Fa."""
    written_interval: str
    """Intervalle (notation music21) entre le son réel et la note écrite : « M2 » pour un
    instrument en Sib, dont la partie est écrite une seconde majeure au-dessus du son réel."""
    clef: Clef
    aliases: tuple[str, ...]
    """Formes reconnues dans un nom de partie, en minuscules et sans accents."""

    @property
    def pitched(self) -> bool:
        return self.clef != "percussion"


def _i(key: str, name: str, tonality: str, interval: str, clef: Clef, *aliases: str) -> Instrument:
    return Instrument(key, name, tonality, interval, clef, aliases)


# L'ordre compte : à nom égal, le premier instrument est celui retenu par défaut
# (« trompette » seule désigne la trompette en Sib).
INSTRUMENTS: tuple[Instrument, ...] = (
    _i("piccolo", "Piccolo", "Ut", "-P8", "sol", "piccolo", "petite flute", "picc"),
    _i("flute", "Flûte", "Ut", "P1", "sol", "flute", "flute traversiere", "fl"),
    _i("hautbois", "Hautbois", "Ut", "P1", "sol", "hautbois", "oboe", "htb"),
    _i(
        "clarinette-sib",
        "Clarinette Sib",
        "Sib",
        "M2",
        "sol",
        "clarinette",
        "clarinet",
        "clar",
        "cl",
    ),
    _i("clarinette-mib", "Clarinette Mib", "Mib", "-m3", "sol", "petite clarinette", "clarinette"),
    _i(
        "clarinette-basse",
        "Clarinette basse Sib",
        "Sib",
        "M9",
        "sol",
        "clarinette basse",
        "bass clarinet",
    ),
    _i(
        "saxophone-soprano",
        "Saxophone soprano Sib",
        "Sib",
        "M2",
        "sol",
        "saxophone soprano",
        "sax soprano",
        "saxo soprano",
        "soprano sax",
    ),
    _i(
        "saxophone-alto",
        "Saxophone alto Mib",
        "Mib",
        "M6",
        "sol",
        "saxophone alto",
        "sax alto",
        "saxo alto",
        "alto sax",
        "alto saxophone",
        "alto",
    ),
    _i(
        "saxophone-tenor",
        "Saxophone ténor Sib",
        "Sib",
        "M9",
        "sol",
        "saxophone tenor",
        "sax tenor",
        "saxo tenor",
        "tenor sax",
        "tenor saxophone",
        "tenor",
    ),
    _i(
        "saxophone-baryton",
        "Saxophone baryton Mib",
        "Mib",
        "M13",
        "sol",
        "saxophone baryton",
        "sax baryton",
        "saxo baryton",
        "baritone sax",
        "baritone saxophone",
        "sax bar",
    ),
    _i("trompette-sib", "Trompette Sib", "Sib", "M2", "sol", "trompette", "trumpet", "tpt", "trp"),
    _i("trompette-ut", "Trompette Ut", "Ut", "P1", "sol", "trompette"),
    _i("cornet-sib", "Cornet Sib", "Sib", "M2", "sol", "cornet", "cornet a pistons"),
    _i("bugle-sib", "Bugle Sib", "Sib", "M2", "sol", "bugle", "flugelhorn", "bgl"),
    _i("clairon-sib", "Clairon Sib", "Sib", "M2", "sol", "clairon"),
    _i("cor-fa", "Cor Fa", "Fa", "P5", "sol", "cor", "horn", "french horn", "hn"),
    _i("cor-mib", "Cor Mib", "Mib", "M6", "sol", "cor", "alto mib", "tenor horn"),
    _i("trombone", "Trombone", "Ut", "P1", "fa", "trombone", "tbn", "trb"),
    _i("trombone-sib", "Trombone Sib", "Sib", "M9", "sol", "trombone"),
    _i(
        "baryton-sib",
        "Baryton Sib",
        "Sib",
        "M9",
        "sol",
        "baryton",
        "baritone",
        "saxhorn baryton",
        "bar",
    ),
    _i("euphonium", "Euphonium", "Ut", "P1", "fa", "euphonium", "euph"),
    _i(
        "saxhorn-basse-sib",
        "Saxhorn basse Sib",
        "Sib",
        "M9",
        "sol",
        "saxhorn basse",
        "basse sib",
        "saxhorn",
        "euphonium",
    ),
    _i("tuba", "Tuba", "Ut", "P1", "fa", "tuba", "contrebasse", "basse", "tb"),
    _i("soubassophone", "Soubassophone", "Ut", "P1", "fa", "soubassophone", "sousaphone", "sousa"),
    _i(
        "glockenspiel",
        "Glockenspiel",
        "Ut",
        "-P15",
        "sol",
        "glockenspiel",
        "lyre",
        "carillon",
        "glock",
    ),
    _i("xylophone", "Xylophone", "Ut", "-P8", "sol", "xylophone", "xylo"),
    _i(
        "percussions",
        "Percussions",
        "Ut",
        "P1",
        "percussion",
        "percussions",
        "percussion",
        "caisse claire",
        "grosse caisse",
        "cymbales",
        "cymbale",
        "tambour",
        "batterie",
        "timbales",
        "drums",
        "perc",
    ),
)

_BY_KEY = {instrument.key: instrument for instrument in INSTRUMENTS}

_TONALITIES = {
    "Sib": ("sib", "si b", "bb", "b b"),
    "Mib": ("mib", "mi b", "eb", "e b"),
    "Fa": ("fa", "en f", "in f"),
    "Ut": ("ut", "en ut", "en do", "in c"),
}

_ORDINAL = re.compile(r"\b([1-6])\s*(?:er|re|ere|e|eme|nd|st|rd|th)?\b")
_ROMAN = {"i": 1, "ii": 2, "iii": 3, "iv": 4}


def normalize(text: str) -> str:
    """Minuscules, sans accents ni ponctuation, espaces simples."""
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    ascii_text = "".join(char for char in decomposed if not unicodedata.combining(char))
    return " ".join(re.sub(r"[^a-z0-9]+", " ", ascii_text).split())


def get_instrument(key: str) -> Instrument:
    return _BY_KEY[key]


def find_instrument(label: str) -> Instrument | None:
    """Reconnaît l'instrument d'un nom de partie (« 2e Trompette en Ut », « Sax. Alto »…)."""
    text = f" {normalize(label)} "
    tonality = next(
        (name for name, forms in _TONALITIES.items() if any(f" {f} " in text for f in forms)),
        None,
    )
    best: tuple[int, int, int] | None = None
    found: Instrument | None = None
    for order, instrument in enumerate(INSTRUMENTS):
        matched = [len(alias) for alias in instrument.aliases if f" {alias} " in text]
        if not matched:
            continue
        score = (max(matched), int(instrument.tonality == tonality), -order)
        if best is None or score > best:
            best, found = score, instrument
    return found


def parse_pupitre(label: str) -> int | None:
    """Numéro de pupitre (« 2e Trompette », « Trompette Sib 2 », « Trompette II »)."""
    text = normalize(label)
    match = _ORDINAL.search(text)
    if match:
        return int(match.group(1))
    for word in text.split():
        if word in _ROMAN:
            return _ROMAN[word]
    return None
