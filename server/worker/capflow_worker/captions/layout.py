"""
Fixed caption layout: where every word sits on screen, computed once per caption.

libass lays a line out again in every subtitle event, so when the spoken word grows
(pop/scale animations) the whole line re-centres and the other words jiggle. Instead we
measure each word with HarfBuzz (the same shaper libass uses), pin every word to its
own position, and let animations scale words around their own centre, the way the
browser preview does with CSS transforms.
"""
from dataclasses import dataclass
from functools import lru_cache

import uharfbuzz as hb

from ..config import FONTS_DIR


@dataclass
class PlacedWord:
    index: int      # position in caption["words"]
    x: float        # centre of the word
    y: float        # centre of its line
    width: float


@dataclass
class PlacedLine:
    left: float
    right: float
    top: float
    bottom: float


@lru_cache(maxsize=None)
def _hb_font(file):
    face = hb.Face(hb.Blob.from_file_path(str(FONTS_DIR / file)))
    return hb.Font(face), face.upem


def text_width(text, face, ass_font_size, letter_spacing=0.0):
    """Width in pixels that libass will give `text` at the given ASS font size.
    face: FontMetrics of the file that draws it (see fonts.font_face)."""
    if face is None:
        return len(text) * ass_font_size * 0.5  # unknown font: rough estimate
    font, units_per_em = _hb_font(face.file)

    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    hb.shape(font, buffer, {"kern": True, "liga": True})
    advance = sum(pos.x_advance for pos in buffer.glyph_positions)

    # libass sizes fonts so that the full line height (not the em) equals the font size
    em_pixels = ass_font_size / face.line_height
    return advance * em_pixels / units_per_em + letter_spacing * len(buffer.glyph_infos)


def layout_caption(lines, words, face, ass_font_size, letter_spacing, center_x, center_y, alignment):
    """
    Place every word of a caption.
    lines: word indices per line; words: display text per word index.
    alignment: "left" | "center" | "right" (lines align inside the caption block).
    Returns (placed words, placed lines).
    """
    line_height = ass_font_size  # libass line spacing equals the font size
    space = text_width(" ", face, ass_font_size, letter_spacing)
    widths = [text_width(w, face, ass_font_size, letter_spacing) for w in words]

    line_widths = [sum(widths[i] for i in line) + space * (len(line) - 1) for line in lines]
    block_width = max(line_widths, default=0)
    block_top = center_y - line_height * len(lines) / 2

    placed_words, placed_lines = [], []
    for line_number, (line, line_width) in enumerate(zip(lines, line_widths)):
        if alignment == "left":
            x = center_x - block_width / 2
        elif alignment == "right":
            x = center_x + block_width / 2 - line_width
        else:
            x = center_x - line_width / 2
        top = block_top + line_height * line_number
        placed_lines.append(PlacedLine(left=x, right=x + line_width, top=top, bottom=top + line_height))

        for i in line:
            placed_words.append(PlacedWord(index=i, x=x + widths[i] / 2, y=top + line_height / 2, width=widths[i]))
            x += widths[i] + space

    return placed_words, placed_lines
