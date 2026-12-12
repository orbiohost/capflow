"""
ASS override tags that animate the active (currently spoken) word.
Mirrors the `.caption-anim-<id>` keyframes in client/src/app/globals.css; ids are listed in
server/shared/src/animations.js.

An animation is more than a tag string: libass can only move a word with \\move (which
replaces \\pos), mask it with \\clip, and pivot it with \\org, and all three need the word's
pixel position. So each animation is described here in font-relative units and the renderer
(ass.py) turns it into tags for a concrete word.
"""
from dataclasses import dataclass

from .numbers import js_round


@dataclass(frozen=True)
class Animation:
    tags: str = ""                 # scale / rotation / shear / colour / blur transitions
    dx: float = 0.0                # start offset from the word's resting place, in em (font size)
    dy: float = 0.0
    move_ms: int = 0               # \move duration (0 = no motion)
    clip: bool = False             # mask the word to its own line box (masked reveals)
    pivot_dy: float | None = None  # rotate around a point this many em below the word's centre
    alpha: tuple = ()              # ((ms, alpha 0x00-0xFF), ...) keyframes; first one is the start


def animation_for(animation, rest_scale=100, color="&H00FFFFFF&", base_blur=0, flash="&HFFFFFF&"):
    """
    rest_scale: the size the word settles at (100, or 115 when highlightMode is "scale").
    color: the word's resting fill colour (used by colour-flash effects).
    flash: the colour colour-flash starts from (white, except on a white-flashing box).
    base_blur: the blur the word's style already has, so blur effects settle back to it.
    Each animation starts from an exaggerated pose and transitions (\\t) back to rest.
    """
    s = rest_scale

    def p(percent):
        return js_round(percent * s / 100)

    def sc(percent):
        return f"\\fscx{p(percent)}\\fscy{p(percent)}"

    rest = f"\\fscx{s}\\fscy{s}"
    fade_in = lambda ms: ((0, 0xFF), (ms, 0x00))  # noqa: E731

    table = {
        # --- classic scale / rotation pops (unchanged) -------------------------------
        "pop": Animation(f"{sc(118)}\\t(0,100,{rest})"),
        "bounce": Animation(f"\\fscx{s}\\fscy{p(125)}\\t(0,80,\\fscy{p(95)})\\t(80,140,\\fscy{s})"),
        "glow": Animation(f"{rest}\\blur6\\t(0,100,\\blur2)"),
        "zoom-in": Animation(f"{sc(126)}\\t(0,110,{sc(106)})"),
        "float": Animation(f"{sc(110)}\\t(0,120,{rest})"),
        "shimmer": Animation(f"{sc(114)}\\blur4\\t(0,100,\\blur1{rest})"),
        "slam": Animation(f"{sc(160)}\\t(0,70,{sc(92)})\\t(70,120,{rest})"),
        "shake": Animation(f"{sc(112)}\\frz3\\t(0,50,\\frz-3)\\t(50,100,\\frz2)\\t(100,150,\\frz0{rest})"),
        "wobble": Animation(f"\\frz-8{sc(90)}\\t(0,70,\\frz5{sc(118)})\\t(70,130,\\frz0{rest})"),
        "rubber-band": Animation(
            f"\\fscx{p(135)}\\fscy{p(75)}\\t(0,60,\\fscx{p(75)}\\fscy{p(125)})"
            f"\\t(60,110,\\fscx{p(115)}\\fscy{p(85)})\\t(110,160,{rest})"
        ),
        "flip": Animation(f"\\frx80{sc(85)}\\t(0,80,\\frx-15{sc(110)})\\t(80,140,\\frx0{rest})"),
        "pulse-throb": Animation(f"{sc(124)}\\t(0,80,{sc(104)})\\t(80,140,{rest})"),
        "glitch": Animation(f"{sc(114)}\\frz2\\t(0,40,\\frz-2)\\t(40,80,\\frz1)\\t(80,120,\\frz0{rest})"),
        "popup": Animation(f"{sc(82)}\\t(0,70,{sc(114)})\\t(70,130,{rest})"),
        "fade-in": Animation(rest, alpha=((0, 0x80), (120, 0x00))),
        # --- slide family: real vertical motion (used to be a vertical stretch) -----------
        "slide-up": Animation(rest, dy=0.25, move_ms=180, alpha=fade_in(150)),
        "slide-up-cascade": Animation(rest, dy=0.3, move_ms=200, alpha=fade_in(170)),
        "slide-up-mask": Animation(rest, dy=1.0, move_ms=220, clip=True),
        "slide-up-spring": Animation(
            f"{sc(94)}\\t(0,140,{sc(108)})\\t(140,240,{rest})", dy=0.4, move_ms=140, alpha=fade_in(120)
        ),
        "slide-up-fade": Animation(f"{sc(96)}\\t(0,240,{rest})", dy=0.22, move_ms=240, alpha=((0, 0xE0), (220, 0x00))),
        # --- motion entrances ------------------------------------------------------------
        "drop-in": Animation(
            f"\\fscx{s}\\fscy{p(112)}\\t(0,120,\\fscx{p(112)}\\fscy{p(86)})\\t(120,220,{rest})",
            dy=-0.7, move_ms=120, alpha=fade_in(80),
        ),
        "rise-pop": Animation(
            f"{sc(70)}\\t(0,110,{sc(114)})\\t(110,200,{rest})", dy=0.5, move_ms=110, alpha=fade_in(90)
        ),
        "glide-left": Animation(rest, dx=0.9, move_ms=200, alpha=fade_in(160)),
        "glide-right": Animation(rest, dx=-0.9, move_ms=200, alpha=fade_in(160)),
        # Fast horizontal hit; the shear makes the top trail behind, then snaps past on impact
        "punch-left": Animation(
            f"\\fax-0.25{sc(118)}\\t(0,90,\\fax0.12)\\t(90,170,\\fax0{rest})",
            dx=1.4, move_ms=90, alpha=((0, 0x80), (50, 0x00)),
        ),
        "punch-right": Animation(
            f"\\fax0.25{sc(118)}\\t(0,90,\\fax-0.12)\\t(90,170,\\fax0{rest})",
            dx=-1.4, move_ms=90, alpha=((0, 0x80), (50, 0x00)),
        ),
        "spin-in": Animation(
            f"\\frz-200{sc(30)}\\t(0,170,\\frz8{sc(110)})\\t(170,240,\\frz0{rest})", alpha=fade_in(100)
        ),
        # Hangs from a point above the word and swings to a stop
        "swing": Animation(
            f"{rest}\\frz18\\t(0,90,\\frz-12)\\t(90,180,\\frz6)\\t(180,260,\\frz-2)\\t(260,320,\\frz0)",
            pivot_dy=-0.9, alpha=fade_in(60),
        ),
        "tilt-3d": Animation(f"{rest}\\fry-85\\t(0,150,\\fry14)\\t(150,240,\\fry0)", alpha=fade_in(90)),
        # --- impact ----------------------------------------------------------------------
        "stamp": Animation(
            f"\\frz-12{sc(240)}\\t(0,90,\\frz2{sc(92)})\\t(90,160,\\frz0{rest})", alpha=fade_in(70)
        ),
        "elastic-pop": Animation(
            f"{sc(10)}\\t(0,90,{sc(132)})\\t(90,160,{sc(88)})\\t(160,230,{sc(106)})\\t(230,290,{rest})"
        ),
        "jelly": Animation(
            f"{rest}\\fax0.3\\t(0,70,\\fax-0.22)\\t(70,140,\\fax0.12)\\t(140,210,\\fax-0.05)\\t(210,260,\\fax0)"
        ),
        "heartbeat": Animation(
            f"{rest}\\t(0,70,{sc(122)})\\t(70,140,{rest})\\t(140,210,{sc(114)})\\t(210,290,{rest})"
        ),
        # --- light & colour ------------------------------------------------------------
        "color-flash": Animation(f"\\1c{flash}{sc(110)}\\t(0,180,\\1c{color}{rest})"),
        "neon-flicker": Animation(
            rest, alpha=((0, 0xFF), (40, 0x00), (70, 0xC0), (100, 0x00), (130, 0x90), (150, 0x00))
        ),
        "blur-reveal": Animation(f"\\blur14{sc(112)}\\t(0,220,\\blur{base_blur}{rest})", alpha=fade_in(160)),
    }
    # "none" and "typewriter" have no per-word motion
    return table.get(animation, Animation(rest if s != 100 else ""))


def animation_tags(animation, rest_scale=100):
    """Tag string only (no motion/mask/alpha). Kept for callers that just need the transform part."""
    return animation_for(animation, rest_scale).tags
