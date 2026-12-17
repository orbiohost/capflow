"""Checking a link (title, length, the qualities it really has) and downloading one quality.

Picture and sound usually come as separate files; FFmpeg joins them without re-encoding, so
the quality is kept and the server does little work. Up to 1080p H.264 is preferred (it plays
everywhere); above that sites like YouTube only have VP9 or AV1, which go into MP4 as they are.
A quality is only offered when the original has it: nothing is ever enlarged and called 4K.
"""
import re
import shutil
import time
from pathlib import Path

import yt_dlp
from yt_dlp.utils import DownloadError

from .errors import Cancelled, Stopping, UserError
from .sites import SITES, BlockedLink, check_public, check_site_url, resolve_short_link

# standard qualities, by the short side of the picture (a 1080x1920 reel is "1080p")
STEPS = (2160, 1440, 1080, 720, 480, 360, 240)
# disk: the parts plus the joined file, and room left for everything else on the machine
DISK_FACTOR = 2.2
DISK_HEADROOM = 3 * 1024**3
DISK_UNKNOWN_SIZE_MIN_FREE = 8 * 1024**3


def _base_params(site):
    return {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        # only this site's own extractors: never the generic one, which would open any page
        "allowed_extractors": SITES[site]["extractors"],
        "socket_timeout": 30,
        "retries": 5,
        "fragment_retries": 10,
        "concurrent_fragment_downloads": 4,
        "cachedir": False,
        # no cookies, no logins, no proxies: public videos only
        "cookiefile": None,
    }


def _extract(url, site):
    check_site_url(url, site)
    try:
        with yt_dlp.YoutubeDL(_base_params(site)) as ydl:
            info = ydl.extract_info(url, download=False)
    except DownloadError as e:
        # a short link no extractor knows (pin.it, fb.watch...): follow it, checking each hop
        if "no suitable extractor" not in str(e).lower() and "unsupported url" not in str(e).lower():
            raise
        final = resolve_short_link(url, site)
        if final == url:
            raise
        with yt_dlp.YoutubeDL(_base_params(site)) as ydl:
            info = ydl.extract_info(final, download=False)
    if not info:
        raise UserError("No video was found at this link.")
    if info.get("_type") in ("playlist", "multi_video"):
        entries = [e for e in (info.get("entries") or []) if e]
        if len(entries) != 1:
            raise UserError("This link is a list of videos. Open one video and copy its link.")
        info = entries[0]
    if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
        raise UserError("Live streams and premieres can't be downloaded until they have ended.")
    if info.get("_has_drm") or info.get("has_drm"):
        raise UserError("This video is copy-protected, so it can't be downloaded.")
    return info


def _short_side(f):
    w, h = f.get("width"), f.get("height")
    if w and h:
        return min(w, h)
    return h or w or 0


def _step(short):
    """The standard quality a picture's short side counts as (720 for 720, also for 712)."""
    for s in STEPS:
        if short >= s * 0.95:
            return s
    return 0


def _size(f, duration):
    size = f.get("filesize") or f.get("filesize_approx")
    if size:
        return int(size)
    if f.get("tbr") and duration:
        return int(f["tbr"] * 1000 / 8 * duration)
    return None


def _is_video(f):
    return f.get("vcodec") not in (None, "none") and _short_side(f) > 0 and f.get("ext") != "mhtml"


def _has_audio(f):
    return f.get("acodec") not in (None, "none")


def _is_audio_only(f):
    return f.get("vcodec") == "none" and _has_audio(f)


def _codec(f):
    v = (f.get("vcodec") or "").lower()
    if v.startswith(("avc", "h264")):
        return "H.264"
    if v.startswith(("vp9", "vp09")):
        return "VP9"
    if v.startswith(("av01", "av1")):
        return "AV1"
    if v.startswith(("hev", "hvc", "h265")):
        return "HEVC"
    return v.split(".")[0].upper() or "video"


def _usable(formats):
    # drop DRM and formats yt-dlp can't fetch directly
    return [f for f in formats if not f.get("has_drm") and (f.get("url") or f.get("fragments"))]


def _pick_video(candidates, step):
    """Best format for a quality: H.264 up to 1080p (plays everywhere), then MP4, then bitrate."""

    def score(f):
        h264 = _codec(f) == "H.264"
        return (
            h264 if step <= 1080 else _codec(f) in ("VP9", "AV1"),
            f.get("ext") == "mp4",
            _has_audio(f) and not h264,  # a joined file needs no merging, but H.264 wins first
            f.get("fps") or 0,
            f.get("tbr") or 0,
        )

    return max(candidates, key=score)


def _pick_audio(formats):
    audios = [f for f in formats if _is_audio_only(f)]
    if not audios:
        return None
    # M4A (AAC) goes into MP4 everywhere; otherwise the best sound there is
    return max(audios, key=lambda f: (f.get("ext") == "m4a", f.get("abr") or f.get("tbr") or 0))


def _plan(info):
    """{ step: video format } and the sound format, from what the video really has."""
    formats = _usable(info.get("formats") or [info])
    by_step = {}
    for f in formats:
        if _is_video(f):
            step = _step(_short_side(f))
            if step:
                by_step.setdefault(step, []).append(f)
    videos = {step: _pick_video(fs, step) for step, fs in by_step.items()}
    return videos, _pick_audio(formats), formats


def probe(url, site):
    """What the user sees before choosing: title, thumbnail, length and the qualities on offer."""
    info = _extract(url, site)
    duration = info.get("duration")
    videos, audio, formats = _plan(info)
    audio_size = _size(audio, duration) if audio else None
    options = []
    for step in sorted(videos, reverse=True):
        f = videos[step]
        size = _size(f, duration)
        if size and not _has_audio(f) and audio_size:
            size += audio_size
        options.append({
            "id": f"v{step}",
            "label": "4K" if step >= 2160 else f"{step}p",
            "kind": "video",
            "height": step,
            "sizeBytes": size,
            "codec": _codec(f),
            # a tall picture (reel, short): a new project for it is made 9:16
            "portrait": bool(f.get("height") and f.get("width") and f["height"] > f["width"]),
        })
    if audio or any(_has_audio(f) for f in formats):
        options.append({"id": "audio", "label": "Sound only", "kind": "audio", "height": 0, "sizeBytes": audio_size, "codec": "M4A"})
    if not options:
        raise UserError("This video has no downloadable versions.")
    return {
        "title": (info.get("title") or info.get("description") or "Video")[:300],
        "thumbnail": info.get("thumbnail"),
        "duration": float(duration) if duration else None,
        "uploader": (info.get("uploader") or info.get("channel") or "")[:120] or None,
        "options": options,
        "webpage_url": info.get("webpage_url") or url,
    }


def safe_name(title, ext):
    name = re.sub(r'[\x00-\x1f<>:"/\\|?*]+', " ", title or "").strip(" .")
    name = re.sub(r"\s+", " ", name)[:150].strip() or "video"
    return f"{name}{ext}"


class _Watch:
    """Progress hook state: reports progress, and stops on cancel, shutdown or passing max_bytes."""

    def __init__(self, expected, max_bytes, on_progress, should_stop):
        self.expected = expected or 0
        self.max_bytes = max_bytes
        self.on_progress = on_progress
        self.should_stop = should_stop
        self.files = {}
        self.last = 0.0

    def hook(self, d):
        name = d.get("filename") or d.get("tmpfilename") or "?"
        if d.get("status") == "downloading":
            self.files[name] = d.get("downloaded_bytes") or 0
            if not self.expected:
                # a single file whose size is only known now
                self.expected = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
        elif d.get("status") == "finished":
            self.files[name] = d.get("total_bytes") or d.get("downloaded_bytes") or self.files.get(name, 0)
        got = sum(self.files.values())
        if self.max_bytes and got > self.max_bytes:
            raise UserError("This video is bigger than the storage you have left. Free up space or upgrade, then try again, or download it to your device instead.")
        now = time.monotonic()
        if now - self.last >= 1.5:
            self.last = now
            self.should_stop()  # raises Cancelled / Stopping
            fraction = min(got / self.expected, 1.0) if self.expected else 0.0
            self.on_progress(0.9 * fraction)  # the last tenth is joining and saving


def download(url, site, option, work_dir, *, max_bytes, on_progress, on_joining, should_stop):
    """Download one quality into work_dir. Returns (path, title)."""
    info = _extract(url, site)  # fresh: media addresses expire
    duration = info.get("duration")
    videos, audio, formats = _plan(info)

    if option["kind"] == "audio":
        chosen = [audio] if audio else [max((f for f in formats if _has_audio(f)), key=lambda f: f.get("tbr") or 0)]
        spec = chosen[0]["format_id"]
    else:
        video = videos.get(option["height"])
        if not video:
            raise UserError(f"{option['label']} is no longer offered for this video. Check the link again.")
        chosen = [video] + ([audio] if audio and not _has_audio(video) else [])
        spec = "+".join(f["format_id"] for f in chosen)

    # every address about to be fetched must be public (redirects inside the site included)
    for f in chosen:
        if f.get("url"):
            check_public(f["url"])

    expected = sum(_size(f, duration) or 0 for f in chosen)
    free = shutil.disk_usage(work_dir).free
    if expected and expected * DISK_FACTOR + DISK_HEADROOM > free:
        raise UserError("The server is short of space for a video this big right now. Please try again later.")
    if not expected and free < DISK_UNKNOWN_SIZE_MIN_FREE:
        raise UserError("The server is short of space right now. Please try again later.")
    if max_bytes and expected and expected > max_bytes * 1.02:
        raise UserError("This video is bigger than the storage you have left. Free up space or upgrade, then try again, or download it to your device instead.")

    watch = _Watch(expected, max_bytes, on_progress, should_stop)

    def pp_hook(d):
        if d.get("status") == "started" and d.get("postprocessor") in ("Merger", "FFmpegExtractAudio", "FFmpegVideoRemuxer"):
            on_joining()

    params = {
        **_base_params(site),
        "format": spec,
        "outtmpl": str(Path(work_dir) / "media.%(ext)s"),
        "paths": {"temp": str(work_dir)},
        "merge_output_format": "mp4",
        "progress_hooks": [watch.hook],
        "postprocessor_hooks": [pp_hook],
        "overwrites": True,
    }
    if option["kind"] == "audio":
        # M4A works in the editor; AAC sound is only repackaged, anything else is converted
        params["postprocessors"] = [{"key": "FFmpegExtractAudio", "preferredcodec": "m4a"}]
    elif len(chosen) == 1 and chosen[0].get("ext") != "mp4":
        params["postprocessors"] = [{"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"}]

    try:
        with yt_dlp.YoutubeDL(params) as ydl:
            ydl.process_ie_result(info, download=True)
    except DownloadError as e:
        # our own stops travel inside yt-dlp's error
        cause = e.exc_info[1] if getattr(e, "exc_info", None) else None
        if isinstance(cause, (Cancelled, Stopping, UserError, BlockedLink)):
            raise cause from e
        raise

    ext = ".m4a" if option["kind"] == "audio" else ".mp4"
    path = Path(work_dir) / f"media{ext}"
    if not path.exists():
        found = [p for p in Path(work_dir).glob("media.*") if p.suffix in (".mp4", ".m4a")]
        if not found:
            raise UserError("The download finished but no file came out. Please try again.")
        path = found[0]
    return path, info.get("title") or "video"
