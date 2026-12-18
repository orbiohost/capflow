"""Caption style defaults. Mirrors DEFAULT_STYLE in server/shared/src/presets.js."""
import re

DEFAULT_STYLE = {
    "fontFamily": "Montserrat",
    "fontSize": 48,
    "fontWeight": "800",
    "italic": False,
    "uppercase": True,
    "letterSpacing": 1,
    "textColor": "#FFFFFF",
    "highlightColor": "#FFE600",
    "outlineColor": "#000000",
    "outlineWidth": 0,
    "shadowColor": "#000000",
    "shadowBlur": 6,
    "shadowOffsetX": 2,
    "shadowOffsetY": 2,
    "boxColor": "#000000",
    "boxOpacity": 0,
    "boxPaddingX": 16,
    "boxPaddingY": 8,
    "boxBorderRadius": 8,
    "position": "bottom",
    "positionY": 78,
    "positionX": 50,
    "alignment": "center",
    "lineSpacing": 1.1,
    "animation": "pop",
    "highlightMode": "word-swap",
    "wordReveal": False,
    "maxWordsPerLine": 4,
    "maxCharsPerLine": 32,
    "maxLines": 2,
    "splitOnPunctuation": True,
    "splitOnComma": False,
    "pauseSplit": 0.65,
    "minDuration": 0,
    "linger": 0,
    "avoidOrphans": False,
    "autoEmoji": True,
    "hidePunctuation": False,
    "profanityFilter": False,
}

_COLOR_RE = re.compile(r"^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\))$")

# Fonts in assets/fonts that include Devanagari glyphs
DEVANAGARI_FONTS = ["Noto Sans Devanagari", "Hind", "Mukta", "Poppins", "Anek Devanagari ExtraBold", "Khand", "Rozha One", "Kalam"]
DEVANAGARI_FALLBACK_FONT = "Noto Sans Devanagari"


def resolve_style(style_config):
    """
    Fill missing keys (older projects store partial styles) with defaults, and sanitize what the
    browser sent: style values are written into the .ass file, so a font name or colour with a
    comma or newline could otherwise inject extra subtitle lines or styles.
    """
    from .fonts import bundled_fonts

    overrides = {k: v for k, v in (style_config or {}).items() if v is not None}
    style = {**DEFAULT_STYLE, **overrides}
    for key, value in list(style.items()):
        if key.endswith("Color"):
            style[key] = value if isinstance(value, str) and _COLOR_RE.match(value) else DEFAULT_STYLE.get(key, "#FFFFFF")
        elif isinstance(value, str):
            style[key] = "".join(c for c in value if c.isprintable() and c not in ",{}\\")[:120]
        elif not isinstance(value, (bool, int, float)):
            style[key] = DEFAULT_STYLE.get(key)
    if style["fontFamily"] not in bundled_fonts():
        style["fontFamily"] = DEFAULT_STYLE["fontFamily"]
    return style
