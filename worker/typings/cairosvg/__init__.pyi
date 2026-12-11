# Stub minimal : cairosvg n'est pas typé. Seule la fonction utilisée par le pipeline est décrite.

def svg2pdf(
    bytestring: bytes | None = None,
    *,
    file_obj: object | None = None,
    url: str | None = None,
    dpi: float = 96,
    parent_width: float | None = None,
    parent_height: float | None = None,
    scale: float = 1,
    unsafe: bool = False,
    write_to: str | None = None,
    output_width: float | None = None,
    output_height: float | None = None,
) -> bytes | None: ...
def svg2png(
    bytestring: bytes | None = None,
    *,
    file_obj: object | None = None,
    url: str | None = None,
    dpi: float = 96,
    parent_width: float | None = None,
    parent_height: float | None = None,
    scale: float = 1,
    unsafe: bool = False,
    background_color: str | None = None,
    write_to: str | None = None,
    output_width: float | None = None,
    output_height: float | None = None,
) -> bytes | None: ...
