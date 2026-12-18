"""
Metrics of the caption fonts in assets/fonts, read straight from the .ttf files.

Why this matters: browsers size text by the font's em, but libass sizes it so that the
font's line height (OS/2 winAscent + winDescent) equals the requested size. The same
number therefore renders 25-50% smaller in the export unless we convert it.

A family can ship several weights (Poppins-Regular, Poppins-Medium, ...). Files are grouped
by their typographic family name (name ID 16, else name ID 1). A family's default face is its
Bold, or its only file; the family is known by that face's name, so saved styles keep working.
libass finds a face by name ID 1 ("Poppins", "Poppins Medium") plus the bold flag, which is
what tells Poppins Regular and Poppins Bold apart.

Run `python -m framity_worker.captions.fonts` to print the table used by the editor
preview (server/shared/src/fonts.js) after adding or changing a font.
"""
import struct
from dataclasses import dataclass, field
from functools import lru_cache

from ..config import FONTS_DIR
from .numbers import js_round


@dataclass(frozen=True)
class FontMetrics:
    file: str
    name: str           # name ID 1, what libass matches \fn against
    weight: int         # OS/2 usWeightClass of the file
    line_height: float  # (winAscent + winDescent) / unitsPerEm


@dataclass
class FontFamily:
    default: FontMetrics
    faces: dict = field(default_factory=dict)  # weight -> FontMetrics

    # the default face's fields, so callers that don't care about weights can ignore them
    @property
    def file(self):
        return self.default.file

    @property
    def line_height(self):
        return self.default.line_height


def _read_metrics(path):
    data = path.read_bytes()
    table_count = struct.unpack(">H", data[4:6])[0]
    tables = {}
    for i in range(table_count):
        tag, _, offset, _ = struct.unpack(">4sIII", data[12 + 16 * i: 28 + 16 * i])
        tables[tag.decode("latin1")] = offset

    units_per_em = struct.unpack(">H", data[tables["head"] + 18: tables["head"] + 20])[0]
    os2 = tables["OS/2"]
    weight = struct.unpack(">H", data[os2 + 4: os2 + 6])[0]
    italic = struct.unpack(">H", data[os2 + 62: os2 + 64])[0] & 1
    win_ascent, win_descent = struct.unpack(">HH", data[os2 + 74: os2 + 78])
    name = _name(data, tables["name"], 1)
    if name is None:
        raise ValueError(f"{path.name} has no family name")
    group = _name(data, tables["name"], 16) or name
    if italic:
        # a real italic is a family of its own ("Playfair Display Italic"), not another weight
        group, name = f"{group} Italic", f"{name} Italic"
    return group, FontMetrics(path.name, name, weight, (win_ascent + win_descent) / units_per_em)


def _name(data, offset, name_id):
    _, count, strings = struct.unpack(">HHH", data[offset: offset + 6])
    for i in range(count):
        platform, _, _, nid, length, start = struct.unpack(">HHHHHH", data[offset + 6 + 12 * i: offset + 18 + 12 * i])
        if nid == name_id:
            raw = data[offset + strings + start: offset + strings + start + length]
            return raw.decode("utf-16-be") if platform in (0, 3) else raw.decode("latin1")
    return None


@lru_cache(maxsize=1)
def bundled_fonts():
    """{family: FontFamily}, keyed by the names the editor stores in style.fontFamily."""
    groups = {}
    for path in sorted(FONTS_DIR.glob("*.ttf")):
        group, metrics = _read_metrics(path)
        groups.setdefault(group, {})[metrics.weight] = metrics

    fonts = {}
    for faces in groups.values():
        default = faces.get(700) if len(faces) > 1 else next(iter(faces.values()))
        if default is None:
            raise ValueError(f"multi-weight family {sorted(faces.values())[0].name} has no Bold to default to")
        fonts[default.name] = FontFamily(default, dict(sorted(faces.items())))
    return fonts


def font_face(family, weight=None):
    """The face that draws `family` at `weight`: that weight if the family has it, else its default.
    Anything that isn't a number (old projects store "800" for every font) means the default."""
    fam = bundled_fonts().get(family)
    if fam is None:
        return None
    if isinstance(weight, (int, float)) and not isinstance(weight, bool):
        return fam.faces.get(int(weight), fam.default)
    return fam.default


def ass_font_size(face, css_px):
    """libass Fontsize that draws text the same size as CSS `font-size: css_px`."""
    return js_round(css_px * (face.line_height if face else 1.0))


def ass_bold(face):
    """Bold flag for the face: picks Bold over Regular when both share a name, and is
    only ever set for files that really are bold, so libass never fakes it."""
    return -1 if face and face.weight >= 600 else 0


if __name__ == "__main__":
    print("export const CAPTION_FONTS = {")
    for family, fam in bundled_fonts().items():
        d = fam.default
        line = f"  '{family}': {{ file: '{d.file}', weight: {d.weight}, lineHeight: {d.line_height:.4f}"
        if len(fam.faces) > 1:
            weights = ", ".join(
                f"{w}: {{ file: '{m.file}', lineHeight: {m.line_height:.4f} }}"
                for w, m in fam.faces.items()
            )
            line += f",\n    weights: {{ {weights} }}"
        print(line + " },")
    print("};")
