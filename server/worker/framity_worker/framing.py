"""
Video framing: crop to another aspect ratio, then zoom and move the video inside the frame.

Mirrors server/shared/src/framing.js (the editor preview) so the export matches what the user sees.
The keys live on the caption style: frameAspect, videoZoom, videoOffsetX, videoOffsetY.
"""
import math

FRAME_RATIOS = {"9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1.0, "4:5": 4 / 5, "21:9": 21 / 9}
MIN_ZOOM, MAX_ZOOM, MAX_OFFSET = 0.2, 4.0, 100.0


def _num(value, fallback):
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) else fallback


def _clamp(value, lo, hi):
    return min(hi, max(lo, value))


def _even(value):
    return max(2, int(round(value / 2)) * 2)


def read_framing(style):
    style = style or {}
    aspect = style.get("frameAspect")
    return {
        "frameAspect": aspect if aspect in FRAME_RATIOS else "original",
        "videoZoom": _clamp(_num(style.get("videoZoom"), 1.0), MIN_ZOOM, MAX_ZOOM),
        "videoOffsetX": _clamp(_num(style.get("videoOffsetX"), 0.0), -MAX_OFFSET, MAX_OFFSET),
        "videoOffsetY": _clamp(_num(style.get("videoOffsetY"), 0.0), -MAX_OFFSET, MAX_OFFSET),
    }


def is_identity(framing):
    return (
        framing["frameAspect"] == "original"
        and framing["videoZoom"] == 1
        and framing["videoOffsetX"] == 0
        and framing["videoOffsetY"] == 0
    )


def frame_size(width, height, frame_aspect):
    """Output frame for the chosen aspect ratio; keeps the source's short side."""
    ratio = FRAME_RATIOS.get(frame_aspect)
    if not ratio or not width or not height:
        return width, height
    short = min(width, height)
    return (_even(short * ratio), _even(short)) if ratio >= 1 else (_even(short), _even(short / ratio))


def framing_filter(src_w, src_h, out_w, out_h, framing):
    """
    FFmpeg filter chain placing the source on an out_w x out_h black frame.

    Only the visible part of the source is cropped out and scaled (cheap even at high zoom),
    then padded to the frame at its position.
    """
    scale = max(out_w / src_w, out_h / src_h) * framing["videoZoom"]
    disp_w, disp_h = src_w * scale, src_h * scale
    x = (out_w - disp_w) / 2 + framing["videoOffsetX"] / 100 * out_w
    y = (out_h - disp_h) / 2 + framing["videoOffsetY"] / 100 * out_h

    # visible rectangle, in frame pixels
    vx0, vy0 = max(0.0, x), max(0.0, y)
    vx1, vy1 = min(float(out_w), x + disp_w), min(float(out_h), y + disp_h)
    if vx1 - vx0 < 2 or vy1 - vy0 < 2:
        # the video was moved off the frame entirely: black frame
        return f"crop=2:2:0:0,scale={out_w}:{out_h},drawbox=c=black:t=fill,setsar=1"

    # the same rectangle in source pixels
    sx, sy = (vx0 - x) / scale, (vy0 - y) / scale
    sw, sh = (vx1 - vx0) / scale, (vy1 - vy0) / scale
    sw, sh = max(1, min(src_w, int(round(sw)))), max(1, min(src_h, int(round(sh))))
    sx, sy = max(0, min(src_w - sw, int(round(sx)))), max(0, min(src_h - sh, int(round(sy))))

    # placed size and position, kept even and inside the frame
    pw = min(out_w, _even(vx1 - vx0))
    ph = min(out_h, _even(vy1 - vy0))
    px = max(0, min(out_w - pw, _even(vx0) if vx0 > 0 else 0))
    py = max(0, min(out_h - ph, _even(vy0) if vy0 > 0 else 0))

    return (
        f"crop={sw}:{sh}:{sx}:{sy},scale={pw}:{ph},"
        f"pad={out_w}:{out_h}:{px}:{py}:black,setsar=1"
    )
