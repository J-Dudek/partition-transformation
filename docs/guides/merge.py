"""Couverture + corps de chaque guide en un seul PDF, avec ses métadonnées."""

import sys
from pathlib import Path

import pymupdf

OUT = Path(sys.argv[1])
GUIDES = {
    "guide-musicien": ("musicien", "Guide du musicien · Partitions de la BAZ"),
    "guide-administrateur": (
        "admin",
        "Guide de l'administrateur · Partitions de la BAZ",
    ),
}
for name, (prefix, title) in GUIDES.items():
    document = pymupdf.open(OUT / f"{prefix}-couverture.pdf")
    body = pymupdf.open(OUT / f"{prefix}-corps.pdf")
    document.insert_pdf(body)
    document.set_metadata(
        {
            "title": title,
            "subject": "Mode d'emploi du site Partitions",
            "author": "la BAZ",
        }
    )
    document.save(OUT / f"{name}.pdf", garbage=4, deflate=True)
    print(
        name,
        document.page_count,
        "pages",
        round((OUT / f"{name}.pdf").stat().st_size / 1e6, 1),
        "Mo",
    )
