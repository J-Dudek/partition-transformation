# cairocffi et fontTools sont peu ou pas typés : leurs types inconnus ne sont tolérés que dans ce
# module.
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportMissingTypeStubs=false
"""Signes musicaux écrits en texte dans une page SVG de Verovio.

Verovio écrit certains signes en texte, avec sa police musicale : la figure de note d'une
indication de tempo (« ♩ = 120 »). Il embarque cette police dans le SVG (@font-face), que le
navigateur lit mais pas cairosvg : le PDF montrerait un carré vide. Avant la conversion, ces
caractères sont remplacés par leur tracé, là où le texte les aurait posés, et le texte qui les suit
est placé après eux.

Pour savoir où tombe un signe, le texte qui le précède est mesuré comme cairosvg le dessinera :
même police, même graisse (le gras des tempos vient de la feuille de style de Verovio), lettre
après lettre. Les blancs du texte sont gardés tels quels (`xml:space="preserve"`) : cairosvg
supprimerait sinon l'espace qui sépare « Swing » de sa noire.
"""

import re
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import cairocffi
import verovio
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

_SVG_NS = "http://www.w3.org/2000/svg"
_SVG = f"{{{_SVG_NS}}}"
_XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"
ElementTree.register_namespace("", _SVG_NS)
ElementTree.register_namespace("xlink", "http://www.w3.org/1999/xlink")

_VEROVIO_FONTS = Path(verovio.__file__).parent / "data" / "fonts"
_FONT_NAME = re.compile(r"[A-Za-z][A-Za-z0-9 _-]*")
_PIXELS = re.compile(r"(-?\d+(?:\.\d+)?)(?:px)?")
_RULE = re.compile(r"([^{}]+)\{([^{}]*)\}")
_CLASS_SELECTOR = re.compile(r"(?:^|\s)g\.([\w-]+)$")
_DECLARATION = re.compile(r"(font-weight|font-style)\s*:\s*([\w-]+)")
# Positionnement que ce module ne reproduit pas : le texte qui en use reste tel quel.
_UNSUPPORTED = ("dx", "dy", "rotate", "textLength", "letter-spacing", "word-spacing")


@dataclass(frozen=True)
class Glyph:
    """Signe d'une police musicale, en unités de la police, l'axe vertical vers le haut."""

    advance: float
    outline: str | None = None  # tracé SVG (attribut `d`) ; aucun pour un blanc


@dataclass(frozen=True)
class MusicFont:
    units_per_em: float
    glyphs: Mapping[str, Glyph]


@dataclass(frozen=True)
class TextStyle:
    family: str
    size: float
    bold: bool = False
    italic: bool = False


MusicFonts = Callable[[str], MusicFont | None]
"""Police musicale de ce nom, ou rien pour une police de texte."""

TextAdvance = Callable[[str, TextStyle], float]
"""Avance d'un texte dans un style, en unités du SVG."""


@cache
def verovio_font(family: str) -> MusicFont | None:
    """Police musicale livrée avec Verovio, reconnue à ses métadonnées SMuFL."""
    if not _FONT_NAME.fullmatch(family):
        return None
    file = _VEROVIO_FONTS / f"{family}.woff2"
    if not file.is_file() or not (_VEROVIO_FONTS / f"{family}_metadata.json").is_file():
        return None
    with TTFont(file) as font:
        outlines = font.getGlyphSet()
        glyphs = {
            chr(code): _glyph(outlines, name) for code, name in (font.getBestCmap() or {}).items()
        }
        units_per_em = font["head"].unitsPerEm  # pyright: ignore[reportAttributeAccessIssue]
    return MusicFont(units_per_em=units_per_em, glyphs=glyphs)


def _glyph(outlines: Any, name: str) -> Glyph:
    pen = SVGPathPen(outlines)
    outlines[name].draw(pen)
    return Glyph(advance=outlines[name].width, outline=pen.getCommands() or None)


def cairo_text_advance(text: str, style: TextStyle) -> float:
    """Avance d'un texte telle que cairosvg la calcule : lettre après lettre, sans crénage."""
    if not text or style.size <= 0:
        return 0.0
    font = _scaled_font(style)
    return sum(font.text_extents(letter)[4] for letter in text)


@cache
def _scaled_font(style: TextStyle) -> cairocffi.ScaledFont:
    face = cairocffi.ToyFontFace(
        style.family,
        cairocffi.FONT_SLANT_ITALIC if style.italic else cairocffi.FONT_SLANT_NORMAL,
        cairocffi.FONT_WEIGHT_BOLD if style.bold else cairocffi.FONT_WEIGHT_NORMAL,
    )
    # métriques non arrondies au pixel, comme sur une surface PDF
    options = cairocffi.FontOptions(
        hint_metrics=cairocffi.HINT_METRICS_OFF, hint_style=cairocffi.HINT_STYLE_NONE
    )
    size = cairocffi.Matrix()
    size.scale(style.size, style.size)
    return cairocffi.ScaledFont(face, size, cairocffi.Matrix(), options)


def outline_music_text(
    svg: str, *, fonts: MusicFonts = verovio_font, advance: TextAdvance = cairo_text_advance
) -> str:
    """Page où chaque signe musical écrit en texte est remplacé par son tracé.

    Rendue telle quelle si elle n'en contient pas. Un texte que ce module ne sait pas placer
    (centré, décalé lettre à lettre, signe absent de la police) est laissé tel quel.
    """
    root = ElementTree.fromstring(svg)
    page = _Page(root, fonts, advance)
    changed = False
    for parent in list(root.iter()):
        for index in reversed(range(len(parent))):
            if parent[index].tag == f"{_SVG}text":
                paths = page.outline(parent[index])
                for offset, path in enumerate(paths, start=1):
                    parent.insert(index + offset, path)
                changed = changed or bool(paths)
    return ElementTree.tostring(root, encoding="unicode") if changed else svg


@dataclass
class _Piece:
    """Texte d'un élément (`owner.text`) ou de la suite d'un de ses enfants (`after.tail`)."""

    text: str
    owner: ElementTree.Element
    after: ElementTree.Element | None = None

    def clear(self) -> None:
        if self.after is None:
            self.owner.text = ""
        else:
            self.after.tail = ""


class _UnsupportedError(Exception):
    """Texte que ce module ne sait pas placer."""


class _Page:
    def __init__(self, root: ElementTree.Element, fonts: MusicFonts, advance: TextAdvance) -> None:
        self._parents = {child: parent for parent in root.iter() for child in parent}
        self._class_styles = _class_styles(root)
        self._fonts = fonts
        self._advance = advance

    def outline(self, text: ElementTree.Element) -> list[ElementTree.Element]:
        """Tracés des signes musicaux de ce texte, le texte étant modifié en conséquence."""
        pieces = list(_pieces(text))
        if not any(self._font(piece.owner) for piece in pieces if piece.text):
            return []
        try:
            x, y = self._origin(text)
            placed = [self._place(piece) for piece in pieces]
        except _UnsupportedError:
            return []
        text.set(_XML_SPACE, "preserve")
        paths: list[ElementTree.Element] = []
        cursor = x
        move_next = False
        for piece, place in zip(pieces, placed, strict=True):
            if not isinstance(place, list):
                if move_next and piece.after is None:
                    piece.owner.set("x", _number(cursor))
                    move_next = False
                cursor += place
                continue
            for glyph, scale in place:
                if glyph.outline is not None:
                    paths.append(_path(glyph.outline, cursor, y, scale))
                cursor += glyph.advance * scale
            piece.clear()
            move_next = True
        return paths

    def _origin(self, text: ElementTree.Element) -> tuple[float, float]:
        if self._property(text, "text-anchor") not in (None, "start"):
            raise _UnsupportedError
        for element in text.iter():
            moved = element is not text and ("x" in element.attrib or "y" in element.attrib)
            if moved or any(name in element.attrib for name in _UNSUPPORTED):
                raise _UnsupportedError
        return _length(text.get("x")), _length(text.get("y"))

    def _place(self, piece: _Piece) -> float | list[tuple[Glyph, float]]:
        """Avance d'un morceau de texte courant ; signes, avec leur échelle, d'un morceau écrit
        dans une police musicale."""
        style = self._style(piece.owner)
        font = self._fonts(style.family)
        if font is None or not piece.text:
            return self._advance(_preserved(piece.text), style)
        scale = style.size / font.units_per_em
        glyphs = [font.glyphs.get(letter) for letter in _preserved(piece.text)]
        if any(glyph is None for glyph in glyphs):
            raise _UnsupportedError
        return [(glyph, scale) for glyph in glyphs if glyph is not None]

    def _font(self, element: ElementTree.Element) -> MusicFont | None:
        return self._fonts(self._family(element))

    def _family(self, element: ElementTree.Element) -> str:
        """Première police demandée, la seule que cairosvg essaie."""
        family = self._property(element, "font-family") or "sans-serif"
        return family.split(",")[0].strip("\"' ")

    def _style(self, element: ElementTree.Element) -> TextStyle:
        """Style que cairosvg donne au texte de cet élément, hérité et feuille de style comprise."""
        weight = self._property(element, "font-weight") or "normal"
        slant = self._property(element, "font-style") or "normal"
        return TextStyle(
            family=self._family(element),
            size=_length(self._property(element, "font-size")),
            bold=weight == "bold" or (weight.isdigit() and int(weight) >= 550),
            italic=slant in ("italic", "oblique"),
        )

    def _property(self, element: ElementTree.Element, name: str) -> str | None:
        node: ElementTree.Element | None = element
        while node is not None:
            declared = self._css(node).get(name) or node.get(name)
            if declared is not None and declared != "inherit":
                return declared
            node = self._parents.get(node)
        return None

    def _css(self, element: ElementTree.Element) -> dict[str, str]:
        if element.tag != f"{_SVG}g":
            return {}
        declarations: dict[str, str] = {}
        for name in element.get("class", "").split():
            declarations.update(self._class_styles.get(name, {}))
        return declarations


def _class_styles(root: ElementTree.Element) -> dict[str, dict[str, str]]:
    """Graisse et style de police que les feuilles de style de Verovio donnent aux `g.classe`."""
    styles: dict[str, dict[str, str]] = {}
    for sheet in root.iter(f"{_SVG}style"):
        for selectors, body in _RULE.findall(sheet.text or ""):
            declarations = dict(_DECLARATION.findall(body))
            for selector in selectors.split(","):
                match = _CLASS_SELECTOR.search(selector.strip())
                if match and declarations:
                    styles.setdefault(match.group(1), {}).update(declarations)
    return styles


def _pieces(element: ElementTree.Element) -> Iterator[_Piece]:
    """Morceaux de texte dans l'ordre où cairosvg les pose."""
    yield _Piece(element.text or "", element)
    for child in element:
        yield from _pieces(child)
        yield _Piece(child.tail or "", element, after=child)


def _preserved(text: str) -> str:
    """Texte tel que cairosvg le lit avec `xml:space="preserve"`."""
    return re.sub("[\n\r\t]", " ", text)


def _length(value: str | None) -> float:
    match = _PIXELS.fullmatch((value or "").strip())
    if match is None:
        raise _UnsupportedError
    return float(match.group(1))


def _number(value: float) -> str:
    return f"{round(value, 3):g}"


def _path(outline: str, x: float, y: float, scale: float) -> ElementTree.Element:
    return ElementTree.Element(
        f"{_SVG}path",
        {
            "class": "music-text",
            "d": outline,
            "transform": (
                f"translate({_number(x)} {_number(y)}) scale({_number(scale)} {_number(-scale)})"
            ),
        },
    )
