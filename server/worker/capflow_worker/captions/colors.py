"""Color conversion between CSS (#RRGGBB / rgba()) and ASS (&HAABBGGRR&)."""
import re

from .numbers import js_round

_RGBA_RE = re.compile(r"^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$", re.I)


def parse_color(value):
    """Parse #RGB, #RRGGBB, #RRGGBBAA, rgb() or rgba() into ("RRGGBB", alpha 0-1)."""
    value = (value or "").strip()

    match = _RGBA_RE.match(value)
    if match:
        r, g, b = (max(0, min(255, int(match.group(i)))) for i in (1, 2, 3))
        alpha = max(0.0, min(1.0, float(match.group(4)))) if match.group(4) is not None else 1.0
        return f"{r:02X}{g:02X}{b:02X}", alpha

    hex_part = value.replace("#", "")
    if len(hex_part) == 3:
        hex_part = "".join(c + c for c in hex_part)
    alpha = 1.0
    if len(hex_part) == 8:
        alpha = int(hex_part[6:8], 16) / 255.0
        hex_part = hex_part[:6]
    if not re.match(r"^[0-9a-fA-F]{6}$", hex_part):
        hex_part = "FFFFFF"
    return hex_part.upper(), alpha


def to_ass_color(color, alpha=1.0):
    """ASS colors are blue-green-red with inverted alpha (00 = opaque, FF = invisible)."""
    hex_part, parsed_alpha = parse_color(color)
    r, g, b = hex_part[0:2], hex_part[2:4], hex_part[4:6]
    ass_alpha = js_round((1.0 - max(0.0, min(1.0, alpha * parsed_alpha))) * 255)
    return f"&H{ass_alpha:02X}{b}{g}{r}&"


def contrast_text_color(background):
    """Black or white, whichever reads better on the given background."""
    hex_part, _ = parse_color(background)
    r, g, b = (int(hex_part[i:i + 2], 16) for i in (0, 2, 4))
    luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
    return "#000000" if luminance > 0.55 else "#FFFFFF"


TRANSPARENT = "&HFF000000&"
