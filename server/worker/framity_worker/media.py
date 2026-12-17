"""FFmpeg / FFprobe helpers: probing, thumbnails, audio extraction and caption burn-in."""
import json
import re
import subprocess
import time
from dataclasses import dataclass

from .config import BASE_DIR, FFMPEG_THREADS, FONTS_DIR
from .framing import framing_filter, is_identity

# Export "quality" choice -> x264 speed preset (CPU-only friendly)
X264_PRESETS = {"ultrafast": "superfast", "fast": "veryfast", "high": "medium"}


@dataclass
class MediaInfo:
    duration: float = 0.0
    # Displayed size: already swapped for phone videos stored sideways with a rotation tag
    # (FFmpeg auto-rotates on decode, so this is the frame every filter and the editor see).
    width: int = 1080
    height: int = 1920
    fps: float = 30.0
    codec: str = ""
    bitrate: int = 0  # bits per second for the whole file, 0 if unknown
    has_audio: bool = True
    audio_codec: str = ""
    # False for audio-only uploads (MP3, M4A, WAV, ...): captions go on a plain vertical canvas
    has_video: bool = True


class RemoteSource(str):
    """
    A source video FFmpeg reads straight from S3 (str() is the signed link) instead of a local
    copy: used for files too big to download (storage.fetch_source). read_range(start, length)
    reads bytes of it, for the few places that look inside the file themselves.
    """

    def __new__(cls, url, *, key, size, suffix, read_range):
        obj = super().__new__(cls, url)
        obj.key, obj.size, obj.suffix, obj.read_range = key, size, suffix, read_range
        return obj

    def __repr__(self):  # never print the signed link (it opens the file for hours)
        return f"RemoteSource({self.key})"


# a long read from S3 can drop: FFmpeg picks up where it was instead of failing the job
_RECONNECT = ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "30"]


def input_args(source):
    """FFmpeg's input options for a source video: a local path, or a RemoteSource."""
    if isinstance(source, RemoteSource):
        return [*_RECONNECT, "-i", str(source)]
    return ["-i", str(source)]


def probe(video_path):
    """Read duration, resolution and frame rate. Falls back to 1080x1920@30 on failure."""
    cmd = ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(video_path)]
    try:
        data = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
    except Exception as e:
        print(f"[Worker] ffprobe error: {e}")
        return MediaInfo()

    fmt = data.get("format", {})
    streams = data.get("streams", [])
    info = MediaInfo(duration=float(fmt.get("duration", 0) or 0))
    info.bitrate = _to_int(fmt.get("bit_rate"))
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    info.has_audio = audio_stream is not None
    info.audio_codec = str((audio_stream or {}).get("codec_name", "")).lower()
    # cover art in an MP3 / M4A shows up as a one-frame "video" stream: that is not a picture to caption
    video_stream = next(
        (s for s in streams if s.get("codec_type") == "video" and not (s.get("disposition") or {}).get("attached_pic")),
        None,
    )
    info.has_video = video_stream is not None
    if video_stream:
        info.width = int(video_stream.get("width", 1080))
        info.height = int(video_stream.get("height", 1920))
        info.fps = _parse_frame_rate(video_stream.get("r_frame_rate", "30/1"))
        info.codec = str(video_stream.get("codec_name", "")).lower()
        if abs(_rotation(video_stream)) % 180 == 90:
            info.width, info.height = info.height, info.width
    return info


def _rotation(stream):
    """Degrees a player must rotate the picture: newer FFmpeg reports display-matrix side data, older a tag."""
    for side in stream.get("side_data_list", []) or []:
        if "rotation" in side:
            return _to_int(side["rotation"])
    return _to_int((stream.get("tags") or {}).get("rotate"))


def _to_int(value):
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return 0


# --- Editor preview copy ---------------------------------------------------------------
# What the browser gets in the editor. Two problems make playback slow or blank:
#  * the file *layout*: fragmented MP4s (screen recorders, many phone/editing apps) and MP4s
#    with their index (moov) at the end make the player walk the file with many small
#    requests before it can start or seek. Fixed by a lossless remux: seconds, no re-encode.
#  * the *picture*: 4K, HEVC, 60 fps or very high bitrates stutter or show black in browsers.
#    Fixed by a light 720p H.264 re-encode that every device decodes in hardware.
PREVIEW_SHORT_SIDE = 720
PREVIEW_MAX_FPS = 30
PREVIEW_BROWSER_CODECS = {"h264"}
PREVIEW_MAX_SOURCE_BITRATE = 8_000_000
PREVIEW_MAX_SOURCE_SHORT_SIDE = 1080
PREVIEW_PLAYABLE_SUFFIXES = {".mp4", ".m4v", ".mov", ".webm"}
_MP4_SUFFIXES = {".mp4", ".m4v", ".mov"}
# served as video/quicktime, which Firefox and Chrome on Linux won't play: always rewritten as MP4
_QUICKTIME_SUFFIXES = {".mov", ".qt"}
# audio an MP4 can carry that every browser plays; anything else (camera PCM, ALAC...) becomes AAC
_MP4_BROWSER_AUDIO = {"aac", "mp3"}


def mp4_layout(path):
    """
    Walk the top-level boxes of an MP4/MOV: {"faststart": moov before mdat, "fragmented": has moof}.
    Only box headers are read, so this is instant even for huge files.
    """
    layout = {"faststart": False, "fragmented": False}
    if isinstance(path, RemoteSource):
        try:
            return _walk_boxes(path.read_range, path.size, layout)
        except Exception as e:  # noqa: BLE001 - unknown layout: the preview plan assumes the worst
            print(f"[Worker] Could not read the file's layout from storage: {e}")
            return layout
    try:
        with open(path, "rb") as f:
            f.seek(0, 2)
            file_size = f.tell()

            def read(offset, length):
                f.seek(offset)
                return f.read(length)

            return _walk_boxes(read, file_size, layout)
    except OSError:
        return layout


def _walk_boxes(read, file_size, layout):
    """Top-level boxes through read(offset, length), header by header."""
    seen_moov = False
    offset = 0
    while offset + 8 <= file_size:
        header = read(offset, min(16, file_size - offset))
        size = int.from_bytes(header[0:4], "big")
        kind = header[4:8]
        if size == 1:  # 64-bit size follows
            size = int.from_bytes(header[8:16], "big")
        elif size == 0:  # box runs to the end of the file
            size = file_size - offset
        if size < 8:
            break
        if kind == b"moov":
            seen_moov = True
        elif kind == b"mdat" and not seen_moov:
            return layout  # index after the data: not fast-start
        elif kind == b"moof":
            layout["fragmented"] = True
            break
        offset += size
    layout["faststart"] = seen_moov
    return layout


def preview_plan(info, suffix, layout):
    """'encode' (light re-encode), 'remux' (fix the layout only), or None (original is fine)."""
    suffix = suffix.lower()
    if (
        info.codec not in PREVIEW_BROWSER_CODECS
        or suffix not in PREVIEW_PLAYABLE_SUFFIXES
        or min(info.width, info.height) > PREVIEW_MAX_SOURCE_SHORT_SIDE
        or info.bitrate > PREVIEW_MAX_SOURCE_BITRATE
        or info.fps > PREVIEW_MAX_FPS + 1
    ):
        return "encode"
    if suffix in _QUICKTIME_SUFFIXES or (info.has_audio and info.audio_codec and info.audio_codec not in _MP4_BROWSER_AUDIO):
        return "remux"
    if suffix in _MP4_SUFFIXES and (layout.get("fragmented") or not layout.get("faststart")):
        return "remux"
    return None


def needs_preview(info, suffix=".mp4", layout=None):
    return preview_plan(info, suffix, layout or {"faststart": True}) is not None


def make_preview(video_path, out_path, info, mode="encode"):
    """
    mode "remux":  same streams, rewritten as a plain MP4 with the index first.
    mode "encode": 720p (short side) H.264 + AAC, a keyframe every second, index first.
    Both keep the source's orientation and aspect ratio.
    """
    if mode == "remux":
        # the picture is copied as is; sound an MP4 can't carry for browsers (PCM from cameras) is made AAC
        audio = ["-c:a", "copy"] if info.audio_codec in _MP4_BROWSER_AUDIO else ["-c:a", "aac", "-b:a", "160k", "-ac", "2"]
        cmd = [
            "ffmpeg", "-y", *input_args(video_path),
            "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", *audio,
            "-movflags", "+faststart", str(out_path),
        ]
        _run_ffmpeg(cmd, "optimise the video for the editor")
        return

    short = min(PREVIEW_SHORT_SIDE, min(info.width, info.height))
    short -= short % 2
    scale = f"scale=-2:{short}" if info.width >= info.height else f"scale={short}:-2"
    filters = [scale]
    if info.fps > PREVIEW_MAX_FPS + 1:
        filters.append(f"fps={PREVIEW_MAX_FPS}")

    cmd = [
        "ffmpeg", "-y", *input_args(video_path),
        "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", ",".join(filters),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-profile:v", "main", "-pix_fmt", "yuv420p",
        # a keyframe every second makes seeking and scrubbing land instantly
        "-force_key_frames", "expr:gte(t,n_forced*1)",
        "-c:a", "aac", "-b:a", "96k", "-ac", "2",
        "-movflags", "+faststart",
        "-threads", str(FFMPEG_THREADS),
        str(out_path),
    ]
    _run_ffmpeg(cmd, "create the editor preview")


def _parse_frame_rate(rate):
    """"30000/1001" -> 29.97"""
    if "/" in rate:
        num, den = rate.split("/")
        return round(float(num) / max(1, float(den)), 2)
    return float(rate)


class MissingVideoError(RuntimeError):
    """A file the job needs isn't in the S3 bucket (deleted, or expired by the hourly cleanup)."""

    def __init__(self, key):
        self.key = key
        super().__init__(f"{key} is not in the storage bucket")


class DiskSpaceError(RuntimeError):
    """Not enough free disk on this worker to process a video this big (checked before downloading)."""

    def __init__(self, size_bytes, free_bytes, source_bytes=None):
        self.size_bytes = size_bytes
        self.free_bytes = free_bytes
        self.source_bytes = source_bytes
        super().__init__(f"needs ~{size_bytes / 1e9:.1f} GB of scratch space, {free_bytes / 1e9:.1f} GB free")


class MediaError(RuntimeError):
    """An FFmpeg step failed; the message says which step and FFmpeg's own reason."""


def _run_ffmpeg(cmd, step):
    result = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if result.returncode != 0:
        lines = [line for line in (result.stderr or "").strip().splitlines() if line.strip()]
        reason = lines[-1] if lines else f"exit code {result.returncode}"
        raise MediaError(f"Could not {step}: {reason}")


def extract_thumbnail(video_path, thumb_path, timestamp=0.5):
    cmd = ["ffmpeg", "-y", "-ss", str(timestamp), *input_args(video_path), "-frames:v", "1", "-q:v", "2", str(thumb_path)]
    _run_ffmpeg(cmd, "read the video (thumbnail)")


def extract_waveform(audio_path, image_path, width=720, height=1280):
    """A waveform picture standing in for the thumbnail of an audio-only upload."""
    cmd = [
        "ffmpeg", "-y", "-i", str(audio_path),
        "-filter_complex",
        f"aformat=channel_layouts=mono,showwavespic=s={width}x{height // 3}:colors=0xa78bfa,"
        f"pad={width}:{height}:0:(oh-ih)/2:color=0x16121f",
        "-frames:v", "1", "-q:v", "3", str(image_path),
    ]
    _run_ffmpeg(cmd, "draw the audio waveform")


def extract_audio(video_path, audio_path):
    """16 kHz mono PCM WAV, the format both speech engines expect."""
    cmd = ["ffmpeg", "-y", *input_args(video_path), "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", str(audio_path)]
    _run_ffmpeg(cmd, "extract the audio track (does the video have sound?)")


def _filter_path(path):
    """Path usable inside an ffmpeg filter string. Relative paths avoid escaping the Windows drive colon."""
    try:
        return str(path.relative_to(BASE_DIR)).replace("\\", "/")
    except ValueError:
        return str(path).replace("\\", "/").replace(":", "\\:")


def build_render_command(*, video_path, ass_path, out_path, source, target_size, duration, options, framing=None):
    """
    FFmpeg command that burns the .ass subtitles into the output.

    framing (see framing.py) crops the video to the output's aspect ratio, zoomed and moved.

    options.transparentWebm -> captions only, VP9 with alpha
    options.greenScreen     -> captions only, over chroma green
    otherwise               -> captions over the original video
    """
    target_width, target_height = target_size
    video_filter = f"ass=filename='{_filter_path(ass_path)}':fontsdir='{_filter_path(FONTS_DIR)}'"
    if framing and not is_identity(framing):
        video_filter = f"{framing_filter(source.width, source.height, target_width, target_height, framing)},{video_filter}"
    elif (target_width, target_height) != (source.width, source.height):
        video_filter = (
            f"scale={target_width}:{target_height}:force_original_aspect_ratio=decrease,"
            f"pad={target_width}:{target_height}:(ow-iw)/2:(oh-ih)/2,{video_filter}"
        )

    common = ["-threads", str(FFMPEG_THREADS), "-progress", "pipe:1"]
    canvas = f"s={target_width}x{target_height}:d={duration}"
    if options.get("transparentWebm"):
        return ["ffmpeg", "-y", "-f", "lavfi", "-i", f"color=c=black@0.0:{canvas}", "-vf", video_filter,
                "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "2M", "-deadline", "realtime", "-cpu-used", "8",
                *common, str(out_path)]

    # Encoding is where the CPU time goes (libass drawing is cheap). x264 "veryfast" is about
    # twice as fast as "fast" at the same CRF with a near-identical file size.
    x264_preset = X264_PRESETS.get(options.get("quality", "fast"), "veryfast")
    x264 = ["-c:v", "libx264", "-preset", x264_preset, "-crf", str(options.get("crf", 20)),
            "-pix_fmt", "yuv420p", "-movflags", "+faststart"]

    if options.get("greenScreen"):
        return ["ffmpeg", "-y", "-f", "lavfi", "-i", f"color=c=0x00FF00:{canvas}", "-vf", video_filter,
                *x264, *common, str(out_path)]

    if not source.has_video:
        # an audio upload: the captions on a dark canvas, with the recording as the sound track
        captions_only = f"ass=filename='{_filter_path(ass_path)}':fontsdir='{_filter_path(FONTS_DIR)}'"
        return ["ffmpeg", "-y", "-f", "lavfi", "-i", f"color=c=0x111111:{canvas}:r=30", *input_args(video_path),
                "-map", "0:v:0", "-map", "1:a:0", "-vf", captions_only, "-shortest",
                *x264, "-c:a", "aac", "-b:a", "192k", *common, str(out_path)]

    return ["ffmpeg", "-y", *input_args(video_path), "-vf", video_filter,
            *x264, "-c:a", "aac", "-b:a", "192k", *common, str(out_path)]


def run_ffmpeg_with_progress(cmd, duration, on_progress, report_every=0.8):
    """Run FFmpeg, calling on_progress(percent) while it works. Raises if FFmpeg fails."""
    print(f"[Worker] Running FFmpeg render: {' '.join(cmd)}")
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)

    out_time_re = re.compile(r"out_time_ms=(\d+)")
    last_report = time.time()
    for line in proc.stdout:
        match = out_time_re.search(line)
        if not match or duration <= 0:
            continue
        seconds_done = float(match.group(1)) / 1_000_000
        percent = min(99.0, max(5.0, round(seconds_done / duration * 100.0, 1)))
        if time.time() - last_report > report_every:
            last_report = time.time()
            on_progress(percent)

    proc.wait()
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg render process failed with exit code {proc.returncode}")
