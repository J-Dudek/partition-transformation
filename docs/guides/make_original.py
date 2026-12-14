"""« Original » déposé : la partie juste imprimée en A4 par un autre éditeur (Verovio, autre mise en
page), avec le grain d'une photo de téléphone redressée. Écrit original.svg, original-1.jpg (l'original
que garde le worker) et saints-clarinette-1.jpg (la photo déposée dans les captures)."""

import io
import json
import random
import sys
from pathlib import Path

import cairosvg
import verovio
from PIL import Image, ImageChops, ImageDraw, ImageFilter

DATA = Path(sys.argv[1])
toolkit = verovio.toolkit()
toolkit.setOptions(
    {
        "pageWidth": 2100,
        "pageHeight": 2970,
        "pageMarginTop": 120,
        "pageMarginBottom": 120,
        "pageMarginLeft": 140,
        "pageMarginRight": 140,
        "scale": 50,
        "adjustPageHeight": False,
        "header": "auto",
        "footer": "none",
        "spacingSystem": 10,
        "breaks": "auto",
        "svgViewBox": True,
    }
)
xml = (
    (DATA / "saints-original.musicxml")
    .read_text()
    .replace("Clarinette Sib 1", "Clarinet 1")
)
toolkit.loadData(xml)
svg = toolkit.renderToSVG(1)
(DATA / "original.svg").write_text(svg)

WIDTH = 1240
page = Image.open(
    io.BytesIO(
        cairosvg.svg2png(
            bytestring=svg.encode(), output_width=WIDTH, background_color="white"
        )
    )
).convert("L")
random.seed(7)
# encre un peu grise et floue, papier crème, grain et lumière inégale d'une photo
# redressée et découpée à la partie, comme le worker la garde
box = page.point(lambda v: 255 if v < 200 else 0).getbbox()
assert box
MARGIN = 48
crop = (
    max(0, box[0] - MARGIN),
    max(0, box[1] - MARGIN),
    min(page.width, box[2] + MARGIN),
    min(page.height, box[3] + MARGIN),
)
page = page.crop(crop)
(DATA / "original-crop.json").write_text(json.dumps({"width": WIDTH, "crop": crop}))
page = page.filter(ImageFilter.GaussianBlur(0.7)).point(lambda v: 40 + v * 215 // 255)
noise = Image.effect_noise(page.size, 18).filter(ImageFilter.GaussianBlur(0.6))
page = ImageChops.add(page, noise, scale=1.0, offset=-128)
light = Image.new("L", page.size)
draw = ImageDraw.Draw(light)
for y in range(page.height):
    for_band = int(235 + 20 * (1 - abs(y / page.height - 0.35)))
    draw.line([(0, y), (page.width, y)], fill=min(255, for_band))
light = light.resize(page.size)
page = ImageChops.multiply(page, light)
tint = Image.merge(
    "RGB", [page.point(lambda v: min(255, v + 4)), page, page.point(lambda v: v * 0.93)]
)
tint.save(DATA / "original-1.jpg", quality=82)
tint.save(DATA / "saints-clarinette-1.jpg", quality=82)
print(tint.size)
