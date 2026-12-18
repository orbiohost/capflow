"""Checking a link (title, length, the qualities it really has) and downloading one quality.

Picture and sound usually come as separate files; FFmpeg joins them without re-encoding, so
the quality is kept and the server does little work. Up to 1080p H.264 is preferred (it plays
everywhere); above that sites like YouTube only have VP9 or AV1, which go into MP4 as they are.
A quality is only offered when the original has it: nothing is ever enlarged and called 4K.

Part of a video (a clip): when the site gives plain web addresses, FFmpeg reads only that stretch
from them (seeking with range requests), so a 30 s part of a 3 hour video costs 30 s of download.
Otherwise the whole video is downloaded and the part cut from it here.
"""
import os
import re
import shutil
import subprocess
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
# parts up to this quality and length are re-encoded (H.264) so they start and end on the exact
# frame; longer or bigger ones are copied as they are, which starts at the keyframe before (up to
# a few seconds early) but costs the server almost nothing
EXACT_CUT_MAX_HEIGHT = 1080
EXACT_CUT_MAX_SECONDS = 20 * 60
# formats FFmpeg can read a stretch of straight from the site (for HLS it fetches only the
# segments the part needs)
DIRECT_PROTOCOLS = ("https", "http", "m3u8", "m3u8_native")
FFMPEG_THREADS = int(os.environ.get("FFMPEG_THREADS", "0"))

TOO_BIG = "This video is bigger than the storage you have left. Free up space or upgrade, then try again, or download it to your device instead."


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
    # M4A (AAC) goes into MP4 everywhere; the original sound rather than YouTube's "DRC" copy
    # (dynamic range squeezed for phones, and refused to FFmpeg's range reads); then the best there is
    return max(audios, key=lambda f: (f.get("ext") == "m4a", "drc" not in str(f.get("format_id", "")).lower(), f.get("abr") or f.get("tbr") or 0))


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
            raise UserError(TOO_BIG)
        now = time.monotonic()
        if now - self.last >= 1.5:
            self.last = now
            self.should_stop()  # raises Cancelled / Stopping
            fraction = min(got / self.expected, 1.0) if self.expected else 0.0
            self.on_progress(0.9 * fraction)  # the last tenth is joining and saving


def download(url, site, option, work_dir, *, max_bytes, on_progress, on_joining, should_stop, clip=None):
    """Download one quality into work_dir; with clip=(start, end) in seconds, only that part.
    Returns (path, title)."""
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

    if clip:
        start, end = clip
        if duration:
            end = min(end, duration)
        if not 0 <= start < end:
            raise UserError("The part chosen is not inside the video any more. Check the link again.")
        clip = (start, end)
    share = (clip[1] - clip[0]) / duration if clip and duration else 1.0
    direct = bool(clip) and all(f.get("url") and f.get("protocol") in DIRECT_PROTOCOLS for f in chosen)

    whole = sum(_size(f, duration) or 0 for f in chosen)
    expected = int(whole * share) if direct else whole  # a cut made here needs the whole video first
    free = shutil.disk_usage(work_dir).free
    if expected and expected * DISK_FACTOR + DISK_HEADROOM > free:
        raise UserError("The server is short of space for a video this big right now. Please try again later.")
    if not expected and free < DISK_UNKNOWN_SIZE_MIN_FREE:
        raise UserError("The server is short of space right now. Please try again later.")
    if max_bytes and whole and whole * share > max_bytes * 1.02:
        raise UserError(TOO_BIG)

    title = info.get("title") or "video"
    if direct:
        on_progress(0.0)
        try:
            path = _cut(
                [(f["url"], f.get("http_headers") or info.get("http_headers")) for f in chosen],
                clip, option, Path(work_dir) / ("part.m4a" if option["kind"] == "audio" else "part.mp4"),
                max_bytes=max_bytes, on_fraction=lambda x: on_progress(0.9 * x), should_stop=should_stop,
            )
            return path, title
        except (Cancelled, Stopping, UserError, BlockedLink):
            raise
        except Exception as e:  # noqa: BLE001 - the site refused a range read: the whole video, then cut here
            print(f"[importer] reading only the part failed, downloading the whole video instead: {str(e)[-300:]}")
            for leftover in Path(work_dir).glob("part.*"):
                leftover.unlink(missing_ok=True)
            if whole and whole * DISK_FACTOR + DISK_HEADROOM > shutil.disk_usage(work_dir).free:
                raise UserError("The server is short of space for a video this big right now. Please try again later.") from e

    if not clip:
        watch = _Watch(expected, max_bytes, on_progress, should_stop)
        return _fetch_whole(info, site, option, chosen, spec, work_dir, watch, on_joining), title

    # the whole video first (no storage limit on it: only the part is kept), then the part
    watch = _Watch(whole, None, lambda x: on_progress(0.6 * x / 0.9), should_stop)
    source = _fetch_whole(info, site, option, chosen, spec, work_dir, watch, lambda: None)
    out = Path(work_dir) / ("part.m4a" if option["kind"] == "audio" else "part.mp4")
    path = _cut([(str(source), None)], clip, option, out, max_bytes=max_bytes,
                on_fraction=lambda x: on_progress(0.6 + 0.3 * x), should_stop=should_stop, local=True)
    source.unlink(missing_ok=True)
    return path, title


def _fetch_whole(info, site, option, chosen, spec, work_dir, watch, on_joining):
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
    return path


def exact_cut(option, length):
    """Re-encode for a frame-exact part? (sound always: it is cheap)"""
    return option["kind"] == "audio" or (option.get("height", 0) <= EXACT_CUT_MAX_HEIGHT and length <= EXACT_CUT_MAX_SECONDS)


def _cut(inputs, clip, option, out, *, max_bytes, on_fraction, should_stop, local=False):
    """FFmpeg: the part clip=(start, end) of inputs [(address or path, http headers)] into out
    (MP4, or M4A for sound). Picture from the first input, sound from the last."""
    start, end = clip
    length = end - start
    exact = exact_cut(option, length)
    args = []
    for source, headers in inputs:
        if not local:
            # a stalled connection fails after 30 s instead of hanging the download
            args += ["-rw_timeout", "30000000", "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5"]
            # web addresses only, also inside an HLS playlist (never file: or other protocols)
            args += ["-protocol_whitelist", "https,http,tls,tcp,crypto"]
            if headers:
                args += ["-headers", "".join(f"{k}: {v}\r\n" for k, v in headers.items())]
        # seeking on the input: only the part is read (with range requests on a web address)
        args += ["-ss", f"{start:.3f}", "-t", f"{length:.3f}", "-i", source]
    last = len(inputs) - 1
    if option["kind"] == "audio":
        args += ["-map", f"{last}:a:0", "-vn", "-c:a", "aac", "-b:a", "192k"]
    else:
        args += ["-map", "0:v:0", "-map", f"{last}:a:0?"]
        if exact:
            args += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k"]
        else:
            args += ["-c", "copy", "-avoid_negative_ts", "make_zero"]
    if FFMPEG_THREADS:
        args += ["-threads", str(FFMPEG_THREADS)]
    args += ["-movflags", "+faststart", "-f", "mp4", str(out)]
    _run_ffmpeg(args, length, out, max_bytes, on_fraction, should_stop)
    if not out.exists() or out.stat().st_size == 0:
        raise UserError("The part came out empty. Choose a slightly longer part and try again.")
    return out


def _run_ffmpeg(args, length, out, max_bytes, on_fraction, should_stop):
    """Run FFmpeg, reporting how far it is (0..1) and stopping on cancel, shutdown or max_bytes."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("FFmpeg is not installed on the importer")
    log = out.with_suffix(".log")
    with open(log, "w+", encoding="utf-8", errors="replace") as err:
        proc = subprocess.Popen(
            [ffmpeg, "-hide_banner", "-nostdin", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-y", *args],
            stdout=subprocess.PIPE, stderr=err, text=True, encoding="utf-8", errors="replace",
        )
        last = 0.0
        try:
            for line in proc.stdout:
                key, _, value = line.strip().partition("=")
                now = time.monotonic()
                if now - last < 1.5:
                    continue
                last = now
                should_stop()  # raises Cancelled / Stopping
                if max_bytes and out.exists() and out.stat().st_size > max_bytes:
                    raise UserError(TOO_BIG)
                if key in ("out_time_us", "out_time_ms") and value.isdigit():
                    on_fraction(min(int(value) / 1e6 / length, 1.0) if length else 0.0)
            proc.wait()
        except BaseException:
            proc.kill()
            proc.wait()
            raise
        if proc.returncode != 0:
            err.seek(0)
            raise RuntimeError(f"FFmpeg failed: {err.read()[-800:]}")
    log.unlink(missing_ok=True)
    if max_bytes and out.stat().st_size > max_bytes:
        raise UserError(TOO_BIG)
