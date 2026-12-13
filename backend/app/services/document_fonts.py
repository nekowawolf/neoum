"""Resolve requested PDF fonts without silently substituting another family."""

import hashlib
import subprocess
from pathlib import Path
from threading import Lock

FONT_REGISTRATION_LOCK = Lock()
# These metrically compatible families are used only when the requested face is not installed.
FONT_FALLBACKS = {"times new roman": ("Tinos", "Liberation Serif")}


class DocumentFontError(ValueError):
    """A safe, user-facing font error that contains no internal file paths."""


def pdf_font_name(family: str) -> str:
    """Keep the bundled default, or register an exact installed font for embedding."""
    import reportlab
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont, TTFError

    if not family:
        name = "NeoumVera"
        path = Path(reportlab.__file__).parent / "fonts" / "Vera.ttf"
        index = 0
    else:
        # These are explicit PDF font names, not aliases for Microsoft fonts.
        builtins = {name.casefold(): name for name in pdfmetrics.standardFonts}
        if family.casefold() in builtins:
            return builtins[family.casefold()]
        try:
            result = subprocess.run(
                ["fc-list", ":scalable=true", "--format=%{family}\t%{style}\t%{file}\t%{index}\n"],
                capture_output=True, text=True, check=True, timeout=5,
            )
        except (OSError, subprocess.SubprocessError):
            raise DocumentFontError(
                "Custom PDF fonts require fontconfig on the backend server. "
                "DOCX can still store the requested font name. Do not substitute another font "
                "or remove the requested font without the user's agreement."
            ) from None

        families_to_try = (family, *FONT_FALLBACKS.get(family.casefold(), ()))
        candidates = []
        for line in result.stdout.splitlines():
            parts = line.split("\t")
            if len(parts) != 4:
                continue
            families, style, filename, raw_index = parts
            if not any(candidate.casefold() in {value.strip().casefold() for value in families.split(",")} for candidate in families_to_try):
                continue
            path = Path(filename)
            if path.suffix.lower() not in {".ttf", ".ttc", ".otf"} or not path.is_file():
                continue
            try:
                index = int(raw_index)
            except ValueError:
                continue
            # Prefer the regular face rather than whichever fc-list happens to emit first.
            styles = {value.strip().casefold() for value in style.split(",")}
            priority = 0 if styles & {"regular", "normal", "roman", "book"} else 1
            candidates.append((priority, filename, index))

        if not candidates:
            raise DocumentFontError(
                "The requested PDF font is not installed as a supported scalable font on the "
                "backend server. Install the requested font and refresh fontconfig (fc-cache), "
                "or use DOCX to store its name. Do not substitute another font or remove the "
                "requested font without the user's agreement."
            )
        _, filename, index = min(candidates)
        path = Path(filename)
        digest = hashlib.sha256(f"{path}:{index}".encode()).hexdigest()[:24]
        name = f"NeoumFont{digest}"

    with FONT_REGISTRATION_LOCK:
        if name not in pdfmetrics.getRegisteredFontNames():
            try:
                pdfmetrics.registerFont(TTFont(name, str(path), subfontIndex=index))
            except (TTFError, OSError, ValueError):
                raise DocumentFontError(
                    "The requested PDF font could not be embedded by the renderer. "
                    "Install a static TrueType version of that font, or use DOCX. "
                    "Do not substitute another font without the user's agreement."
                ) from None
    return name