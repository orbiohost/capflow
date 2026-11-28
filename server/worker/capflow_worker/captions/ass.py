"""
Build the .ass subtitle file that FFmpeg (libass) burns into the video.

Every word is its own subtitle event pinned to a precomputed position (see layout.py),
so animating the spoken word never moves the others. For each word we emit:
  before it is spoken   -> plain text (skipped for wordReveal/typewriter, which build the line)
  while it is spoken    -> highlight colour + animation, scaled around the word's centre
  after it was spoken   -> plain text
Boxes (caption background, "box" highlight) are vector rectangles drawn underneath.
"""
import re

from .animations import animation_for
from .colors import contrast_text_color, to_ass_color
from .fonts import ass_bold, ass_font_size, bundled_fonts, font_face
from .grouping import group_captions, split_into_lines
from .layout import layout_caption
from .numbers import js_round
from .styles import DEVANAGARI_FALLBACK_FONT, DEVANAGARI_FONTS, resolve_style

DEVANAGARI_RE = re.compile(r"[ऀ-ॿ]")

STYLE_FORMAT = (
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
    "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
    "Alignment, MarginL, MarginR, MarginV, Encoding"
)
WATERMARK_STYLE = "Style: Watermark,Inter,32,&H70FFFFFF&,&H00000000&,&H00000000&,&H00000000&,0,0,0,0,100,100,1,0,1,1,1,9,40,40,60,1"

# Drawing order: boxes under text, watermark on top
BOX_LAYER, TEXT_LAYER, WATERMARK_LAYER = 0, 1, 2


def format_ass_time(seconds):
    total_ms = max(0, js_round(seconds * 1000))
    centis = (total_ms % 1000) // 10
    secs = (total_ms // 1000) % 60
    mins = (total_ms // 60_000) % 60
    hours = total_ms // 3_600_000
    return f"{hours}:{mins:02d}:{secs:02d}.{centis:02d}"


def escape_ass_text(text):
    """Remove characters libass would read as override blocks."""
    return re.sub(r"[\r\n]+", " ", re.sub(r"[{}]", "", text).replace("\\", "/"))


def _num(value):
    """Compact number for tags: 12.0 -> "12", 12.345 -> "12.35"."""
    rounded = round(value, 2)
    return str(int(rounded)) if float(rounded).is_integer() else str(rounded)


def _dialogue(start, end, text, layer, style_name="Default"):
    return f"Dialogue: {layer},{start},{end},{style_name},,0,0,0,,{text}"


def _fill(color, opacity=1.0):
    """\\1c + \\1a tags for a solid fill colour with opacity."""
    ass = to_ass_color(color, opacity)  # &HAABBGGRR&
    return f"\\1c&H{ass[4:10]}&\\1a&H{ass[2:4]}&"


def _rectangle(center_x, center_y, width, height, fill_tags, extra_tags="", placement=None):
    """A vector rectangle centred on (x, y); extra_tags/placement can animate it like the word on top."""
    w, h = max(1, js_round(width)), max(1, js_round(height))
    placement = placement or f"\\an5\\pos({_num(center_x)},{_num(center_y)})"
    return (
        f"{{{placement}\\bord0\\shad0{fill_tags}{extra_tags}\\p1}}"
        f"m 0 0 l {w} 0 l {w} {h} l 0 {h}{{\\p0}}"
    )


def _alpha_tags(keys, outline_alpha=0, shadow_alpha=0):
    """Alpha keyframes -> tags. Outline/shadow never get more opaque than the style made them."""
    if not keys:
        return ""

    def layers(alpha):
        return f"\\1a&H{alpha:02X}&\\3a&H{max(alpha, outline_alpha):02X}&\\4a&H{max(alpha, shadow_alpha):02X}&"

    tags = layers(keys[0][1])
    for (begin, _), (finish, alpha) in zip(keys, keys[1:]):
        tags += f"\\t({begin},{finish},{layers(alpha)})"
    return tags


class _CaptionRenderer:
    """Everything derived once from the style and frame size."""

    def __init__(self, style, width, height):
        self.style = style
        self.width = width
        self.height = height
        self.scale = height / 1920.0  # styles are authored for a 1080x1920 frame
        # fontSize is a CSS pixel size (what the editor preview shows); libass needs its own units
        self.css_font_size = float(style["fontSize"]) * self.scale
        self.letter_spacing = round(float(style["letterSpacing"]) * self.scale, 2)
        # The face for the chosen weight. Old projects store "800" for every font, which means "font default".
        self.face = font_face(style["fontFamily"], style.get("fontWeight"))
        # A non-default weight the family really has; the Hindi fallback uses it too
        default = bundled_fonts()[style["fontFamily"]].default
        self.chosen_weight = None if self.face is default else self.face.weight

        # positionX/Y is the centre of the caption block (matches the editor preview)
        self.center_x = float(style["positionX"]) / 100.0 * width
        self.center_y = float(style["positionY"]) / 100.0 * height

        self.text_color = to_ass_color(style["textColor"])
        self.highlight_color = to_ass_color(style["highlightColor"])
        self.box_text_color = to_ass_color(contrast_text_color(style["highlightColor"]))

        self.mode = style["highlightMode"]
        self.is_box_mode = self.mode == "box"
        self.has_line_box = float(style["boxOpacity"]) > 0.05
        self.uses_box = self.is_box_mode or self.has_line_box
        self.box_padding = max(4, js_round(float(style["boxPaddingY"]) * self.scale))
        # Words appear only once spoken: the line builds word by word
        self.reveal = bool(style.get("wordReveal")) or style["animation"] == "typewriter"

        # Resting blur/alpha of the outline and shadow, so animations settle back to them
        self.base_blur, self.outline_alpha, self.shadow_alpha = 0, 0x00, 0x33
        self.shadow = self._shadow_tags()

        rest_scale = 115 if self.mode == "scale" else 100
        if self.is_box_mode:
            active_color = self.box_text_color
        else:
            active_color = self.text_color if self.mode == "none" else self.highlight_color
        # On a box the box flashes white, so the word flashes in the box colour to stay readable
        flash = self.highlight_color if self.is_box_mode else "&HFFFFFF&"
        self.word_animation = animation_for(style["animation"], rest_scale, active_color, self.base_blur, flash)
        self.box_animation = animation_for(style["animation"], rest_scale, self.highlight_color, 0)

    def style_line(self):
        style = self.style
        face = self.face
        outline = 0 if self.uses_box else js_round(float(style["outlineWidth"]) * self.scale)
        italic = -1 if style["italic"] else 0
        return (
            f"Style: Default,{face.name},{ass_font_size(face, self.css_font_size)},{self.text_color},"
            f"{self.highlight_color},{to_ass_color(style['outlineColor'])},{to_ass_color(style['shadowColor'], 0.8)},"
            f"{ass_bold(face)},{italic},0,0,100,100,{_num(self.letter_spacing)},0,1,{outline},0,5,0,0,0,1"
        )

    def _shadow_tags(self):
        if self.uses_box:
            return "\\bord0\\shad0"  # boxed styles have no outline/shadow on the text
        style = self.style
        x_shadow = js_round(float(style["shadowOffsetX"]) * self.scale)
        y_shadow = js_round(float(style["shadowOffsetY"]) * self.scale)
        blur = float(style["shadowBlur"])

        if x_shadow == 0 and y_shadow == 0 and blur > 0 and float(style["outlineWidth"]) == 0:
            # A soft blurred border in the shadow colour reads as a glow
            glow = max(1, js_round(blur / 3 * self.scale))
            self.base_blur, self.outline_alpha = glow, 0x60
            return f"\\bord{glow}\\3c{to_ass_color(style['shadowColor'])}\\3a&H60&\\blur{glow}\\shad0"
        if blur > 0 or x_shadow or y_shadow:
            self.base_blur = 1 if float(style["outlineWidth"]) > 0 else 0
            return f"\\xshad{x_shadow}\\yshad{y_shadow}" + ("\\blur1" if float(style["outlineWidth"]) > 0 else "")
        return "\\shad0"

    def _animated(self, animation, x, y, width, height):
        """(positioning tags, animation tags) for a word or its box resting at (x, y)."""
        em = self.css_font_size
        if animation.move_ms:
            placement = (
                f"\\an5\\move({_num(x + animation.dx * em)},{_num(y + animation.dy * em)},"
                f"{_num(x)},{_num(y)},0,{animation.move_ms})"
            )
        else:
            placement = f"\\an5\\pos({_num(x)},{_num(y)})"
        if animation.pivot_dy is not None:
            placement += f"\\org({_num(x)},{_num(y + animation.pivot_dy * em)})"
        if animation.clip:
            # Mask to the word's resting slot so it rises out of an invisible edge
            half_w, half_h = width / 2 + em * 0.15, height / 2
            placement += f"\\clip({_num(x - half_w)},{_num(y - half_h)},{_num(x + half_w)},{_num(y + half_h)})"
        return placement, animation.tags + _alpha_tags(animation.alpha, self.outline_alpha, self.shadow_alpha)

    def font_for(self, caption_text):
        """(font face, ASS size, letter spacing, extra tags) that will actually draw this caption.
        Hindi needs a Devanagari font, and zero letter spacing so libass can join matras."""
        face = self.face
        if not DEVANAGARI_RE.search(caption_text):
            return face, ass_font_size(face, self.css_font_size), self.letter_spacing, ""
        if self.style["fontFamily"] in DEVANAGARI_FONTS:
            return face, ass_font_size(face, self.css_font_size), 0.0, "\\fsp0"
        # the chosen weight carries over to the fallback, the same way the preview's CSS falls back
        fallback = font_face(DEVANAGARI_FALLBACK_FONT, self.chosen_weight)
        size = ass_font_size(fallback, self.css_font_size)
        bold = 1 if ass_bold(fallback) else 0
        return fallback, size, 0.0, f"\\fsp0\\fn{fallback.name}\\fs{size}\\b{bold}"

    def caption_events(self, caption):
        words = [escape_ass_text(w["word"]) for w in caption["words"]]
        lines = split_into_lines(caption["words"], int(self.style["maxWordsPerLine"]), int(self.style["maxCharsPerLine"]))
        face, size, spacing, font_tags = self.font_for(caption["text"])
        placed_words, placed_lines = layout_caption(
            lines, words, face, size, spacing, self.center_x, self.center_y, self.style["alignment"]
        )

        start, end = caption["start"], caption["end"]
        events = []

        if self.has_line_box:
            fill = _fill(self.style["boxColor"], float(self.style["boxOpacity"]))
            for line in placed_lines:
                box = _rectangle((line.left + line.right) / 2, (line.top + line.bottom) / 2,
                                 line.right - line.left + 2 * self.box_padding, line.bottom - line.top, fill)
                events.append((start, end, box, BOX_LAYER))

        for placed in placed_words:
            word = caption["words"][placed.index]
            following = caption["words"][placed.index + 1] if placed.index + 1 < len(caption["words"]) else None
            spoken_from, spoken_to = word["start"], (following["start"] if following else end)
            anchor = f"\\an5\\pos({_num(placed.x)},{_num(placed.y)}){self.shadow}{font_tags}"
            text = words[placed.index]

            if self.mode == "karaoke":
                # \kf sweeps SecondaryColour -> PrimaryColour; the empty \k syllable waits until the word is spoken
                shown_from = spoken_from if self.reveal else start
                wait = js_round((spoken_from - shown_from) * 100)
                sweep = max(1, js_round((spoken_to - shown_from) * 100) - wait)
                karaoke = f"{{{anchor}\\1c{self.highlight_color}\\2c{self.text_color}}}{{\\k{wait}}}{{\\kf{sweep}}}{text}"
                events.append((shown_from, end, karaoke, TEXT_LAYER))
                continue

            plain = f"{{{anchor}\\c{self.text_color}}}{text}"
            if not self.reveal:
                events.append((start, spoken_from, plain, TEXT_LAYER))
            events.append((spoken_to, end, plain, TEXT_LAYER))

            # The slot spans the full line height so masked reveals don't cut accents or descenders
            slot_height = size * 1.3
            if self.is_box_mode:
                box_width = placed.width + 2 * self.box_padding
                placement, motion = self._animated(self.box_animation, placed.x, placed.y, box_width, slot_height)
                box = _rectangle(placed.x, placed.y, box_width, size,
                                 _fill(self.style["highlightColor"]), motion, placement)
                events.append((spoken_from, spoken_to, box, BOX_LAYER))
                color = self.box_text_color
            else:
                color = self.text_color if self.mode == "none" else self.highlight_color
            placement, motion = self._animated(self.word_animation, placed.x, placed.y, placed.width, slot_height)
            active = f"{{{placement}{self.shadow}{font_tags}\\c{color}{motion}}}{text}"
            events.append((spoken_from, spoken_to, active, TEXT_LAYER))

        dialogues = []
        for event_start, event_end, text, layer in events:
            begin, finish = format_ass_time(event_start), format_ass_time(event_end)
            if begin != finish and event_end > event_start:
                dialogues.append(_dialogue(begin, finish, text, layer))
        return dialogues


def generate_ass(transcript, style_config, width, height, render_options=None, duration=None):
    style = resolve_style(style_config)
    renderer = _CaptionRenderer(style, width, height)
    render_options = render_options or {}

    output = [
        "[Script Info]",
        "Title: CapFlow Subtitles",
        "ScriptType: v4.00+",
        "WrapStyle: 2",  # we position every word ourselves; never auto-wrap
        "ScaledBorderAndShadow: yes",
        f"PlayResX: {width}",
        f"PlayResY: {height}",
        "",
        "[V4+ Styles]",
        STYLE_FORMAT,
        renderer.style_line(),
        WATERMARK_STYLE,
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]

    if render_options.get("watermark"):
        watermark = escape_ass_text(render_options.get("watermarkText") or "CapFlow AI")
        end = format_ass_time(duration) if duration else "9:59:59.99"
        output.append(_dialogue("0:00:00.00", end, f"{{\\an9\\pos({width - 40},60)}}{watermark}", WATERMARK_LAYER, "Watermark"))

    for caption in group_captions(transcript.get("segments", []), style):
        if caption["words"] and caption["end"] > caption["start"]:
            output.extend(renderer.caption_events(caption))

    return "\n".join(output) + "\n"
