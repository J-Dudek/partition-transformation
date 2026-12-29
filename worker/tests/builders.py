# music21 n'est que partiellement typé : ses types inconnus sont tolérés dans ce fichier.
# pyright: reportUnknownMemberType=false
"""Constructeurs de données de test : portées synthétiques et MusicXML music21."""

import io
import zipfile
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import cast
from xml.etree import ElementTree

import cairosvg
import cv2
import numpy as np
from music21 import chord, clef, defaults, expressions, key, metadata, meter, note, stream, text
from music21.layout import PageLayout
from music21.musicxml.m21ToXml import GeneralObjectExporter
from music21.style import TextStyle
from numpy.typing import NDArray
from PIL import Image

from pipeline.config import DEFAULT_CONFIG, PipelineConfig
from pipeline.layout import layout
from pipeline.musicxml import export_score, measures_in, parse_score, write_tree
from pipeline.omr import SheetLayout

# --- Images de portées synthétiques -------------------------------------------------


@dataclass(frozen=True)
class StaffSpec:
    """Page synthétique dont l'angle, l'interligne, le bruit et l'ombre sont connus."""

    width: int = 1400
    height: int = 1000
    interline: int = 20
    thickness: int = 3
    staves: int = 4
    angle_deg: float = 0.0
    noise_sigma: float = 0.0
    shadow: float = 0.0
    paper_gray: int = 245
    with_notes: bool = True
    seed: int = 1234


def staff_image(spec: StaffSpec) -> NDArray[np.uint8]:
    rng = np.random.default_rng(spec.seed)
    canvas = np.full((spec.height, spec.width), spec.paper_gray, dtype=np.uint8)
    margin_x = spec.width // 10
    staff_height = 4 * spec.interline
    gap = (spec.height - 2 * margin_x) // max(spec.staves, 1)
    for index in range(spec.staves):
        top = margin_x + index * gap + (gap - staff_height) // 2
        for line in range(5):
            y = top + line * spec.interline - spec.thickness // 2
            canvas[y : y + spec.thickness, margin_x : spec.width - margin_x] = 0
        if spec.with_notes:
            _draw_notes(canvas, rng, spec, top, margin_x)
    return photograph(
        canvas,
        angle_deg=spec.angle_deg,
        shadow=spec.shadow,
        noise_sigma=spec.noise_sigma,
        rng=rng,
        paper_gray=spec.paper_gray,
    )


def photograph(
    page: NDArray[np.uint8],
    *,
    angle_deg: float = 0.0,
    shadow: float = 0.0,
    noise_sigma: float = 0.0,
    rng: np.random.Generator | None = None,
    paper_gray: int = 255,
) -> NDArray[np.uint8]:
    """Simule une photo de la page : inclinaison, ombre et bruit connus."""
    height, width = page.shape
    canvas = page
    if angle_deg:
        matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle_deg, 1.0)
        rotated = cv2.warpAffine(
            page, matrix, (width, height), flags=cv2.INTER_LINEAR, borderValue=(paper_gray,)
        )
        canvas = np.asarray(rotated, dtype=np.uint8)
    pixels = canvas.astype(np.float64)
    if shadow:
        pixels *= shadow_mask(height, width, shadow)
    if noise_sigma:
        generator = rng if rng is not None else np.random.default_rng(0)
        pixels += generator.normal(0.0, noise_sigma, pixels.shape)
    return np.clip(pixels, 0, 255).astype(np.uint8)


def shadow_mask(height: int, width: int, strength: float) -> NDArray[np.float64]:
    """Ombre diagonale douce : 1 en haut à gauche, 1 - strength en bas à droite."""
    ys = np.linspace(0.0, 1.0, height)[:, None]
    xs = np.linspace(0.0, 1.0, width)[None, :]
    ramp = np.clip((ys + xs) / 2.0, 0.0, 1.0)
    return 1.0 - strength * ramp**2


def _draw_notes(
    canvas: NDArray[np.uint8],
    rng: np.random.Generator,
    spec: StaffSpec,
    top: int,
    margin_x: int,
) -> None:
    half = spec.interline / 2
    count = (spec.width - 2 * margin_x) // (3 * spec.interline)
    for slot in range(1, count):
        x = margin_x + slot * 3 * spec.interline
        step = int(rng.integers(0, 9))
        y = round(top + step * half)
        axes = (round(0.65 * spec.interline), round(0.45 * spec.interline))
        cv2.ellipse(canvas, (x, y), axes, -20, 0, 360, (0,), -1)
        stem_x = x + axes[0] - 1
        cv2.line(canvas, (stem_x, y), (stem_x, y - round(3.5 * spec.interline)), (0,), 2)


# --- MusicXML construits avec music21 -----------------------------------------------

Pattern = Sequence[tuple[str, float]]
"""Notes (« C5 »), silences (« r ») ou accords (« B4+A5 », hampe forcée par « ↓ » ou « ↑ » en
fin de nom), avec leur durée en noires."""

DEFAULT_PATTERN: Pattern = (("C5", 1.0), ("D5", 0.5), ("E5", 0.5), ("F5", 1.0), ("G5", 1.0))


def build_score_xml(
    *,
    measures: int = 8,
    title: str | None = "Marche d'essai",
    composer: str | None = "Anonyme",
    part_names: Sequence[str] = ("Trompette Sib 1",),
    key_sharps: int = 0,
    time_signature: str | None = "4/4",
    pattern: Pattern = DEFAULT_PATTERN,
    broken_measures: Iterable[int] = (),
    overfull_measures: Iterable[int] = (),
    with_clef: bool = True,
    bass_clef: bool = False,
    silent_measures: Mapping[str, Iterable[int]] | None = None,
    words: Mapping[int, str] | None = None,
    rehearsal_marks: Mapping[int, str] | None = None,
    lyrics: Mapping[int, str] | None = None,
    measure_patterns: Mapping[int, Pattern] | None = None,
) -> str:
    """Partition à une ou plusieurs parties dont chaque mesure est remplie avec `pattern`, ou
    avec le motif que `measure_patterns` lui donne (par numéro, rempli tel quel).

    Les mesures listées dans `broken_measures` (numérotées à partir de 1) perdent leur
    dernière note et celles de `overfull_measures` gagnent une noire, pour simuler des
    erreurs de reconnaissance.

    `silent_measures` donne, par nom de partie, les mesures remplacées par une pause entière
    (une partie que la reconnaissance a coupée en deux). Dans la première partie, par numéro de
    mesure : `words` place un texte au-dessus de la portée, `rehearsal_marks` un repère de
    répétition et `lyrics` une parole sous la première note.
    """
    broken = set(broken_measures)
    overfull = set(overfull_measures)
    bar_length = float(meter.TimeSignature(time_signature or "4/4").barDuration.quarterLength)
    score = stream.Score()
    score.metadata = metadata.Metadata()
    if title is not None:
        score.metadata.title = title
    if composer is not None:
        score.metadata.composer = composer
    silent = {name: set(numbers) for name, numbers in (silent_measures or {}).items()}
    texts = dict(words or {})
    marks = dict(rehearsal_marks or {})
    sung = dict(lyrics or {})
    for position, part_name in enumerate(part_names):
        part = stream.Part()
        part.partName = part_name
        for number in range(1, measures + 1):
            measure = stream.Measure(number=number)
            if number == 1:
                if with_clef:
                    measure.append(clef.BassClef() if bass_clef else clef.TrebleClef())
                measure.append(key.KeySignature(key_sharps))
                if time_signature is not None:
                    measure.append(meter.TimeSignature(time_signature))
            own = (measure_patterns or {}).get(number)
            notes = (
                [pattern_item(name, length) for name, length in own]
                if own is not None
                else _measure_notes(
                    pattern,
                    bar_length,
                    silent=number in silent.get(part_name, set()),
                    broken=number in broken,
                    overfull=number in overfull,
                )
            )
            if position == 0:
                _annotate(
                    measure,
                    notes,
                    words=texts.get(number),
                    rehearsal_mark=marks.get(number),
                    lyric=sung.get(number),
                )
            for item in notes:
                measure.append(item)
            part.append(measure)
        score.insert(0, part)
    exporter = GeneralObjectExporter(score)
    exporter.makeNotation = False  # sinon music21 comble les mesures incomplètes
    exported: bytes = exporter.parse()
    xml = exported.decode("utf-8")
    if title is None:
        xml = xml.replace(f"<movement-title>{defaults.title}</movement-title>", "", 1)
    if composer is None:
        xml = xml.replace(f'<creator type="composer">{defaults.author}</creator>', "", 1)
    return xml


def _annotate(
    measure: stream.Measure,
    notes: Sequence[note.GeneralNote],
    *,
    words: str | None,
    rehearsal_mark: str | None,
    lyric: str | None,
) -> None:
    """Texte au-dessus de la portée, repère de répétition et parole sous la première note."""
    if words is not None:
        measure.insert(0, expressions.TextExpression(words))
    if rehearsal_mark is not None:
        measure.insert(0, expressions.RehearsalMark(rehearsal_mark))
    if lyric is not None:  # syllabe entière, écrite comme le fait Audiveris
        notes[0].lyrics = [note.Lyric(lyric, syllabic="single", applyRaw=True)]


def with_voices(xml: str, measure_number: int, voices: Sequence[Pattern]) -> str:
    """Remplace le contenu d'une mesure de la première partie par plusieurs voix (un motif
    chacune, rempli tel quel)."""
    score = parse_score(xml)
    measure = measures_in(score.parts[0])[measure_number - 1]
    for element in list(measure.notesAndRests):
        measure.remove(element)
    for pattern in voices:
        voice = stream.Voice()
        for name, length in pattern:
            voice.append(pattern_item(name, length))
        measure.insert(0, voice)
    return export_score(score)


def with_octave_shifts(xml: str, shifts: Mapping[int, str]) -> str:
    """Ajoute à la première partie, en tête des mesures données, une indication d'octave telle
    qu'Audiveris l'écrit : `type` « down » (8va), « up » (8vb), « continue » ou « stop »."""
    root = ElementTree.fromstring(xml)
    part = root.find("part")
    assert part is not None
    for measure in part.findall("measure"):
        kind = shifts.get(int(measure.get("number", "0")))
        if kind is None:
            continue
        direction = ElementTree.Element("direction", placement="above")
        direction_type = ElementTree.SubElement(direction, "direction-type")
        ElementTree.SubElement(direction_type, "octave-shift", type=kind, number="1", size="8")
        first_note = next(
            (index for index, child in enumerate(measure) if child.tag == "note"), len(measure)
        )
        measure.insert(first_note, direction)
    return write_tree(root)


@dataclass(frozen=True)
class SheetSpec:
    """Page (ou demi-page) d'un fichier de parties, telle qu'Audiveris la rend : ses mesures et
    les textes lus hors des portées."""

    measures: int = 4
    title: str | None = None
    """Titre du morceau en grand, imprimé en tête de chaque partie."""
    label: str | None = None
    """Nom de la partie (« Clarinet 2 »), ou son rappel en haut d'une page suivante."""
    pattern: Pattern = DEFAULT_PATTERN
    broken_measures: Iterable[int] = ()
    """Mesures de la page (à partir de 1) privées de leur dernière note."""
    title_size: float = 24.0


LABEL_SIZE = 12.0


def build_part_set_xml(sheets: Sequence[SheetSpec], *, reprint_attributes: bool = True) -> str:
    """Fichier de parties reconnu par Audiveris : une seule partie (« Voice ») dont les mesures
    enchaînent les pages, chacune commençant par un saut de page et gardant ses textes.

    Une page titrée réimprime clé, armure et chiffrage, comme le début d'une partie, sauf si
    `reprint_attributes` est faux. Chaque page porte aussi un numéro lu par l'OCR. Le titre de
    la première page sert de titre du mouvement, comme le fait Audiveris.
    """
    score = stream.Score()
    score.metadata = metadata.Metadata()
    part = stream.Part()
    part.partName = "Voice"
    number = 0
    for page, sheet in enumerate(sheets, start=1):
        broken = set(sheet.broken_measures)
        for position in range(1, sheet.measures + 1):
            number += 1
            measure = stream.Measure(number=number)
            if position == 1 and page > 1:
                measure.insert(0, PageLayout(isNew=True))
            if number == 1 or (position == 1 and sheet.title and reprint_attributes):
                measure.append(clef.TrebleClef())
                measure.append(key.KeySignature(0))
                measure.append(meter.TimeSignature("4/4"))
            notes = _measure_notes(
                sheet.pattern, 4.0, silent=False, broken=position in broken, overfull=False
            )
            for item in notes:
                measure.append(item)
            part.append(measure)
        texts = ((sheet.title, sheet.title_size), (sheet.label, LABEL_SIZE), (str(page), 9.0))
        for content, size in texts:
            if content:
                box = text.TextBox(content, 500, 1300)
                box.page = page
                cast(TextStyle, box.style).fontSize = size
                score.insert(0, box)
    score.insert(0, part)
    exporter = GeneralObjectExporter(score)
    exporter.makeNotation = False
    exported: bytes = exporter.parse()
    # comme Audiveris : le titre de la première page, et pas de compositeur lu
    title = sheets[0].title if sheets else None
    return (
        exported.decode("utf-8")
        .replace(defaults.title, title or "", 1)
        .replace(f'<creator type="composer">{defaults.author}</creator>', "", 1)
    )


def _measure_notes(
    pattern: Pattern, bar_length: float, *, silent: bool, broken: bool, overfull: bool
) -> list[note.GeneralNote]:
    if silent:
        return [note.Rest(quarterLength=bar_length, fullMeasure=True)]
    notes = _fill_measure(pattern, bar_length)
    if broken:
        notes = notes[:-1]
    if overfull:
        notes.append(note.Note("G4", quarterLength=1.0))
    return notes


def _fill_measure(pattern: Pattern, bar_length: float) -> list[note.GeneralNote]:
    items: list[note.GeneralNote] = []
    filled = 0.0
    index = 0
    while filled < bar_length:
        name, length = pattern[index % len(pattern)]
        length = min(length, bar_length - filled)
        items.append(pattern_item(name, length))
        filled += length
        index += 1
    return items


_STEMS = {"↓": "down", "↑": "up"}


def pattern_item(name: str, length: float) -> note.GeneralNote:
    """Élément d'un motif : silence, note ou accord (voir `Pattern`)."""
    if name == "r":
        return note.Rest(quarterLength=length)
    stem = _STEMS.get(name[-1])
    pitches = (name[:-1] if stem else name).split("+")
    item = (
        note.Note(pitches[0], quarterLength=length)
        if len(pitches) == 1
        else chord.Chord(pitches, quarterLength=length)
    )
    if stem:
        item.stemDirection = stem
    return item


# --- Encodage et gravure ----------------------------------------------------------------


def encode_image(pixels: NDArray[np.uint8], image_format: str = "PNG", **options: object) -> bytes:
    """Encode des pixels comme le ferait un appareil photo ou un scanner."""
    buffer = io.BytesIO()
    Image.fromarray(pixels).save(buffer, format=image_format, **options)
    return buffer.getvalue()


def decode_image(data: bytes) -> NDArray[np.uint8]:
    """Pixels en niveaux de gris d'une image encodée (PNG, JPEG…)."""
    pixels = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    assert pixels is not None, "image illisible"
    return np.asarray(pixels, dtype=np.uint8)


def encode_tiff(pages: Sequence[NDArray[np.uint8]]) -> bytes:
    """TIFF de plusieurs pages, comme en produit un scanner."""
    frames = [Image.fromarray(pixels) for pixels in pages]
    buffer = io.BytesIO()
    frames[0].save(buffer, format="TIFF", save_all=True, append_images=frames[1:])
    return buffer.getvalue()


def engraved_page(
    musicxml: str, config: PipelineConfig = DEFAULT_CONFIG, *, dpi: int = 300
) -> NDArray[np.uint8]:
    """Première page gravée par Verovio, rastérisée en niveaux de gris."""
    svg = layout(musicxml, config=config).pages[0]
    png = cairosvg.svg2png(bytestring=svg.encode(), dpi=dpi, background_color="white")
    assert png is not None
    return np.asarray(Image.open(io.BytesIO(png)).convert("L"), dtype=np.uint8)


def build_mxl(document: str, *, container: bool = True) -> bytes:
    """MusicXML compressé (.mxl), comme MuseScore l'exporte : le document et, d'ordinaire, le
    `META-INF/container.xml` qui le désigne."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        if container:
            archive.writestr(
                "META-INF/container.xml",
                '<container><rootfiles><rootfile full-path="partie.musicxml"/></rootfiles>'
                "</container>",
            )
        archive.writestr("partie.musicxml", document)
    return buffer.getvalue()


def build_omr_project(layouts: Mapping[int, SheetLayout]) -> bytes:
    """Projet Audiveris (`.omr`) réduit à ce que lit `omr.read_layouts` : pour chaque image (rang
    à partir de 0), sa taille, son interligne, ses systèmes, leurs mesures et leurs portées de
    cinq lignes."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("book.xml", "<book/>")
        for index, sheet in layouts.items():
            number = index + 1
            archive.writestr(f"sheet#{number}/sheet#{number}.xml", _omr_sheet(sheet))
    return buffer.getvalue()


def _omr_sheet(sheet: SheetLayout) -> str:
    root = ElementTree.Element("sheet")
    ElementTree.SubElement(root, "picture", width=str(sheet.width), height=str(sheet.height))
    scale = ElementTree.SubElement(root, "scale")
    interline = str(sheet.interline)
    ElementTree.SubElement(scale, "interline", min=interline, main=interline, max=interline)
    page = ElementTree.SubElement(root, "page", id="1")
    for number, system in enumerate(sheet.systems, start=1):
        element = ElementTree.SubElement(page, "system", id=str(number))
        for stack, (left, right) in enumerate(system.measures, start=1):
            ElementTree.SubElement(
                element, "stack", id=str(stack), left=str(left), right=str(right)
            )
        for staff in system.staves:
            part = ElementTree.SubElement(element, "part", id=str(staff.part))
            lines = ElementTree.SubElement(ElementTree.SubElement(part, "staff"), "lines")
            for rank in range(5):
                y = str(staff.top + rank * (staff.bottom - staff.top) / 4)
                line = ElementTree.SubElement(lines, "line")
                ElementTree.SubElement(line, "point", x="0", y=y)
                ElementTree.SubElement(line, "point", x=str(sheet.width), y=y)
    return ElementTree.tostring(root, encoding="unicode")
