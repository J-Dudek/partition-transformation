# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=11"]
# ///
"""Icônes du site (onglet, écran d'accueil, application installée) à partir du logo.

    uv run scripts/icons.py chemin/vers/logo.jpeg

Le logo, blanc sur fond noir, est nettoyé des artefacts de compression, recadré au carré sur son
contenu, puis redessiné à chaque taille dans web/public : favicon.ico et icons/.
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

PUBLIC = Path(__file__).resolve().parent.parent / "web" / "public"

# Niveaux en deçà desquels un pixel est du fond, au-delà desquels il est du logo (JPEG bruité).
BLACK_BELOW, WHITE_ABOVE = 40, 215
CORNER_RADIUS = 0.2  # coins arrondis des icônes « any », en part du côté


def logo_mask(source: Path) -> Image.Image:
    """Logo en niveaux de gris (blanc = logo), fond net, recadré au carré centré sur le contenu."""
    span = WHITE_ABOVE - BLACK_BELOW
    levels = [min(255, max(0, (v - BLACK_BELOW) * 255 // span)) for v in range(256)]
    clean = Image.open(source).convert("L").point(levels)
    bounds = clean.point([255 if v > 127 else 0 for v in range(256)]).getbbox()
    if bounds is None:
        raise SystemExit(f"{source} : aucun motif clair sur le fond")
    left, top, right, bottom = bounds
    side = max(right - left, bottom - top)
    x, y = (left + right - side) // 2, (top + bottom - side) // 2
    return clean.crop((x, y, x + side, y + side))  # hors de l'image : fond noir


def icon(mask: Image.Image, size: int, content: float, *, rounded: bool) -> Image.Image:
    """Logo blanc sur carré noir ; `content` : part du côté occupée par le logo."""
    inner = round(size * content)
    offset = (size - inner) // 2
    canvas = Image.new("L", (size, size), 0)
    canvas.paste(mask.resize((inner, inner), Image.Resampling.LANCZOS), (offset, offset))
    image = Image.merge("RGB", (canvas, canvas, canvas))
    if not rounded:
        return image
    corners = Image.new("L", (size, size), 0)
    ImageDraw.Draw(corners).rounded_rectangle(
        (0, 0, size - 1, size - 1), radius=round(size * CORNER_RADIUS), fill=255
    )
    image.putalpha(corners)
    return image


def main(source: Path) -> None:
    mask = logo_mask(source)
    folder = PUBLIC / "icons"
    folder.mkdir(exist_ok=True)
    # Onglet : logo au plus grand, lisible à 16 px.
    icon(mask, 256, 0.9, rounded=True).save(
        PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)]
    )
    for size in (192, 512):
        icon(mask, size, 0.8, rounded=True).save(folder / f"icon-{size}.png", optimize=True)
    # Android découpe l'icône (cercle, goutte…) : logo dans la zone sûre, 80 % du côté au centre.
    icon(mask, 512, 0.6, rounded=False).save(folder / "icon-maskable-512.png", optimize=True)
    # iOS arrondit lui-même et noircit la transparence : carré plein.
    icon(mask, 180, 0.78, rounded=False).save(folder / "apple-touch-icon.png", optimize=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]))
