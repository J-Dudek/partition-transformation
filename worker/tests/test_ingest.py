# PyMuPDF n'est que partiellement typé : ses types inconnus sont tolérés dans ce fichier.
# pyright: reportUnknownMemberType=false, reportUnknownArgumentType=false
import dataclasses
import io

import numpy as np
import pymupdf
import pytest
from PIL import Image

from pipeline.config import PipelineConfig
from pipeline.errors import IngestError
from pipeline.ingest import SourceKind, ingest
from tests.builders import StaffSpec, encode_image, staff_image


def _pdf(
    pages: int, width_pt: float = 595.0, height_pt: float = 842.0, title: str | None = None
) -> bytes:
    document = pymupdf.Document()
    if title is not None:
        document.set_metadata({"title": title})
    for index in range(pages):
        page = document.new_page(width=width_pt, height=height_pt)
        for line in range(5):
            y = 100 + 8 * line
            page.draw_line((50, y), (width_pt - 50, y), width=1)
        page.insert_text((50, 60), f"Page {index + 1}")
    data = document.tobytes()
    document.close()
    return data


def test_une_image_png_donne_une_page_en_niveaux_de_gris() -> None:
    pixels = staff_image(StaffSpec(width=300, height=200, staves=1))
    result = ingest(encode_image(pixels))
    assert result.kind is SourceKind.IMAGE
    assert len(result.pages) == 1
    page = result.pages[0]
    assert page.pixels.dtype == np.uint8
    assert page.pixels.shape == (200, 300)
    assert np.array_equal(page.pixels, pixels)


def test_une_photo_jpeg_couleur_est_convertie_en_gris() -> None:
    rgb = np.zeros((120, 160, 3), dtype=np.uint8)
    rgb[:, :] = (200, 180, 160)
    page = ingest(encode_image(rgb, "JPEG", quality=95, dpi=(200, 200))).pages[0]
    assert page.pixels.ndim == 2
    assert page.dpi == pytest.approx(200, abs=1)
    assert 175 <= int(page.pixels.mean()) <= 195


def test_la_transparence_devient_du_blanc() -> None:
    rgba = np.zeros((50, 50, 4), dtype=np.uint8)  # noir entièrement transparent
    data = encode_image(rgba)
    assert ingest(data).pages[0].pixels.min() == 255


def test_l_orientation_exif_d_une_photo_est_appliquee() -> None:
    portrait = np.full((40, 100), 255, dtype=np.uint8)
    exif = Image.Exif()
    exif[0x0112] = 6  # rotation de 90° à appliquer à l'affichage
    page = ingest(encode_image(portrait, "JPEG", exif=exif)).pages[0]
    assert page.pixels.shape == (100, 40)


def test_un_tiff_multipage_donne_plusieurs_pages() -> None:
    frames = [Image.fromarray(np.full((30, 40), value, dtype=np.uint8)) for value in (10, 200)]
    buffer = io.BytesIO()
    frames[0].save(buffer, format="TIFF", save_all=True, append_images=frames[1:])
    result = ingest(buffer.getvalue())
    assert [page.index for page in result.pages] == [0, 1]
    assert [int(page.pixels.mean()) for page in result.pages] == [10, 200]


def test_un_pdf_est_rasterise_page_par_page_a_la_resolution_configuree(
    config: PipelineConfig,
) -> None:
    result = ingest(_pdf(pages=2))
    assert result.kind is SourceKind.PDF
    assert len(result.pages) == 2
    expected_width = round(595 / 72 * config.raster_dpi)
    for page in result.pages:
        assert page.dpi == config.raster_dpi
        assert page.pixels.ndim == 2
        assert abs(page.pixels.shape[1] - expected_width) <= 1
        assert page.pixels.min() < 100  # les lignes sont bien dessinées


def test_le_titre_inscrit_dans_les_proprietes_d_un_pdf_est_lu() -> None:
    assert ingest(_pdf(pages=1, title="  Marche de la\tFanfare ")).title == "Marche de la Fanfare"


def test_sans_titre_dans_ses_proprietes_un_fichier_n_en_donne_pas() -> None:
    assert ingest(_pdf(pages=1)).title is None
    assert ingest(_pdf(pages=1, title="   ")).title is None
    assert ingest(encode_image(staff_image(StaffSpec()))).title is None


def test_un_fichier_vide_est_refuse() -> None:
    with pytest.raises(IngestError, match="vide"):
        ingest(b"")


def test_un_format_inconnu_est_refuse() -> None:
    with pytest.raises(IngestError, match="format"):
        ingest(b"ceci n'est pas une partition")


def test_une_photo_heic_donne_un_conseil_de_conversion() -> None:
    data = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 32
    with pytest.raises(IngestError, match="JPEG"):
        ingest(data)


def test_une_image_corrompue_est_refusee() -> None:
    with pytest.raises(IngestError, match="illisible"):
        ingest(b"\x89PNG\r\n\x1a\n" + b"\x00" * 20)


def test_un_pdf_corrompu_est_refuse() -> None:
    with pytest.raises(IngestError, match="illisible"):
        ingest(b"%PDF-1.7\n" + b"\x00" * 20)


def test_un_pdf_protege_par_mot_de_passe_est_refuse() -> None:
    document = pymupdf.Document(stream=_pdf(pages=1), filetype="pdf")
    data = document.tobytes(
        encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="secret", owner_pw="secret"
    )
    with pytest.raises(IngestError, match="mot de passe"):
        ingest(data)


def test_trop_de_pages_sont_refusees(config: PipelineConfig) -> None:
    limited = dataclasses.replace(config, max_pages=2)
    with pytest.raises(IngestError, match="3 pages"):
        ingest(_pdf(pages=3), config=limited)


def test_une_image_demesuree_est_refusee(config: PipelineConfig) -> None:
    limited = dataclasses.replace(config, max_image_pixels=100)
    with pytest.raises(IngestError, match="trop grande"):
        ingest(encode_image(np.zeros((20, 20), dtype=np.uint8)), config=limited)
