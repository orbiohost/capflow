"""
The first step of an AI Editor video (API: lib/ai/runner.js): get the user's files ready for the AI.

For each file: its real length and size, a small copy for the AI to watch, the moments where the
picture changes, the speech with the time of every word, and the beat of music. The originals are
only read. The API puts the list in AiEdit.prepFiles and reads the answer from AiEdit.prep.

It isn't a Job: those belong to a caption project, and this has none.
"""
import json
import re
import subprocess
import traceback
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from .. import db, storage
from ..config import FFMPEG_THREADS
from ..media import _run_ffmpeg, extract_audio, input_args, probe
from ..transcription import transcribe

AT_ONCE = 2  # files; the speech service is waited for most of the time
SMALL_SIDE = 768  # price tags must stay readable in the small copy
PHOTO_SIDE = 1600
MIN_SHOT = 0.4  # changes closer together than this are a flash, not a cut
CUT_LEVEL = 0.3
QUIET_DB = -48  # quieter than this from start to end: there is nobody to listen to
MAX_CUTS = 400


def small_video(source, out, info):
    side = min(SMALL_SIDE, max(info.width, info.height))
    side -= side % 2
    scale = f"scale={side}:-2" if info.width >= info.height else f"scale=-2:{side}"
    _run_ffmpeg([
        "ffmpeg", "-y", *input_args(source), "-map", "0:v:0", "-map", "0:a:0?", "-vf", f"{scale},fps=8",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "29", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "48k", "-ac", "1", "-movflags", "+faststart", "-threads", str(FFMPEG_THREADS), str(out),
    ], "make a small copy of the video")


def small_photo(source, out):
    # on white: a cut-out product with a see-through background would turn black
    _run_ffmpeg([
        "ffmpeg", "-y", "-i", str(source), "-filter_complex",
        f"[0:v]scale='min({PHOTO_SIDE},iw)':'min({PHOTO_SIDE},ih)':force_original_aspect_ratio=decrease,format=rgba,split[a][b];"
        "[a]drawbox=c=white@1:t=fill:replace=1[w];[w][b]overlay=format=auto,format=yuvj420p",
        "-frames:v", "1", "-q:v", "3", str(out),
    ], "open the photo")


def small_sound(source, out):
    _run_ffmpeg(["ffmpeg", "-y", *input_args(source), "-vn", "-c:a", "aac", "-b:a", "48k", "-ac", "1", "-movflags", "+faststart", str(out)], "read the sound")


def picture_changes(path):
    """Seconds where one shot ends and the next begins."""
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-an", "-vf", f"select='gt(scene,{CUT_LEVEL})',showinfo", "-f", "null", "-"],
        capture_output=True, text=True, errors="replace",
    )
    cuts = []
    for value in re.findall(r"pts_time:([\d.]+)", result.stderr or ""):
        t = round(float(value), 3)
        if t > MIN_SHOT and (not cuts or t - cuts[-1] >= MIN_SHOT):
            cuts.append(t)
    return cuts[:MAX_CUTS]


def read_samples(wav):
    """The 16 kHz mono sound as floats."""
    raw = wav.read_bytes()
    at = raw.find(b"data")
    return np.frombuffer(raw[at + 8 : at + 8 + (len(raw) - at - 8) // 2 * 2], dtype="<i2").astype(np.float32) / 32768 if at > 0 else np.zeros(0, np.float32)


def loudest_db(samples, rate=16000):
    """How loud the loudest half second is."""
    n = rate // 2
    if len(samples) < n:
        return -120.0
    power = np.square(samples[: len(samples) // n * n]).reshape(-1, n).mean(axis=1).max()
    return float(10 * np.log10(power + 1e-12))


def find_beat(samples, rate=16000, hop=256, frame=1024):
    """{ bpm, first }: the speed of music and the time of its first beat. None when it has no clear beat."""
    samples = samples[: rate * 120]
    if len(samples) < rate * 4:
        return None
    count = 1 + (len(samples) - frame) // hop
    window = np.hanning(frame).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(samples, frame)[::hop][:count]
    loud = np.log1p(100 * np.abs(np.fft.rfft(frames * window, axis=1)))
    rise = np.maximum(0, np.diff(loud, axis=0)).sum(axis=1)
    rise = np.maximum(0, rise - np.convolve(rise, np.ones(32) / 32, "same"))
    if rise.max() <= 0:
        return None
    per_second = rate / hop
    best = (0.0, 0.0, 0.0)
    for bpm in np.arange(70, 171, 0.5):
        step = 60 / bpm * per_second
        # around 115 people clap along; half and double speed fit a beat as well
        taste = np.exp(-0.5 * (np.log2(bpm / 115) / 0.7) ** 2)
        for shift in np.arange(0, step, max(1.0, step / 24)):
            at = np.round(np.arange(shift, len(rise) - 1, step)).astype(int)
            score = float(rise[at].mean()) * taste
            if score > best[0]:
                best = (score, float(bpm), float(shift))
    if best[0] < 1.6 * float(rise.mean()):
        return None
    return {"bpm": round(best[1], 1), "first": round((best[2] + 1) / per_second + frame / rate / 2, 3)}


def compact(segments):
    """The transcript as the Studio keeps it, times to a thousandth."""
    out = []
    for i, s in enumerate(segments):
        words = [{"word": w["word"], "start": round(float(w["start"]), 3), "end": round(float(w["end"]), 3)} for w in s.get("words") or [] if str(w.get("word", "")).strip()]
        out.append({"id": str(s.get("id", i)), "start": round(float(s["start"]), 3), "end": round(float(s["end"]), 3), "text": s["text"], "words": words})
    return out


def prepare_file(file, source, work, language):
    """What the AI needs of one file. file: { id, kind, role }. Returns (facts, small copy or None)."""
    fid, kind = file["id"], file["kind"]
    if kind == "image":
        info = probe(source)
        small = work / f"{fid}.jpg"
        small_photo(source, small)
        return {"id": fid, "kind": kind, "width": info.width, "height": info.height}, small

    info = probe(source)
    facts = {"id": fid, "kind": kind, "duration": round(float(info.duration), 3), "hasAudio": bool(info.has_audio)}
    small = None
    if kind == "video" and info.has_video:
        facts.update(width=int(info.width), height=int(info.height), fps=float(info.fps))
        small = work / f"{fid}.mp4"
        small_video(source, small, info)
        facts["cuts"] = picture_changes(small)
    if not info.has_audio:
        return facts, small
    wav = work / f"{fid}.wav"
    extract_audio(source, wav)
    samples = read_samples(wav)
    if small is None:
        small = work / f"{fid}.m4a"
        small_sound(source, small)
    if file.get("role") == "music":
        facts["beat"] = find_beat(samples)
    elif file.get("role") != "like" and loudest_db(samples) > QUIET_DB:
        try:
            segments, detected = transcribe(wav, language or "auto")
            facts["segments"], facts["language"] = compact(segments), detected
        except Exception as e:  # noqa: BLE001 - a video without its words can still be made
            print(f"[Worker] AI Editor: no speech for {fid}: {e}")
            facts["speechFailed"] = True
    wav.unlink(missing_ok=True)
    return facts, small


def run(edit):
    files = json.loads(edit["prepFiles"] or "[]")
    language = edit["language"]
    done = []

    def one(file):
        with storage.workspace() as work:
            source = storage.fetch_source(storage.to_key(file["key"]), work / f"source{storage.suffix(file['key'])}", makes=0.5)
            facts, small = prepare_file(file, source, work, language)
            if small:
                facts["small"] = storage.upload(small, storage.output_key(edit, f"ai_{edit['id']}_{file['id']}{small.suffix}"))
                facts["smallSize"] = small.stat().st_size
        done.append(file["id"])
        db.update_ai_edit(edit["id"], prepDone=float(len(done)) / max(1, len(files)))
        return facts

    def safely(file):
        try:
            return one(file)
        except Exception as e:  # noqa: BLE001 - one broken file must not stop the others
            traceback.print_exc()
            return {"id": file["id"], "kind": file["kind"], "error": "This file could not be opened", "detail": str(e)[:300]}

    with ThreadPoolExecutor(AT_ONCE) as pool:
        facts = list(pool.map(safely, files))
    db.update_ai_edit(edit["id"], prep=json.dumps(facts), prepStatus="done", prepDone=1.0)
    print(f"[Worker] AI Editor {edit['id']}: {len(facts)} files ready")
