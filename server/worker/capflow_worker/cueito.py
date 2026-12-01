"""
Cueito hosted speech-to-text (https://cueito.com/docs), the first-choice transcription provider.

transcription.transcribe() calls this first when CUEITO_API_KEY is set. Any failure here
(network, timeout, 4xx/5xx, no credits, malformed response) raises CueitoError, and the caller
falls back to the Modal GPU engines.

Cueito takes at most 25 MB per upload and answers synchronous requests within 120 s, so the
16 kHz WAV is cut into short MP3 chunks. Each chunk is transcribed on its own, and its
timestamps are shifted by the chunk's offset. The result has the same segment/word shape as
the Modal engines (studio.py / nova.py).
"""
import random
import subprocess
import tempfile
import time
import wave
from pathlib import Path

import numpy as np
import requests

from .config import CUEITO_API_KEY, CUEITO_BASE_URL, CUEITO_CHUNK_SECONDS, CUEITO_MODEL, CUEITO_TIMEOUT_SECONDS

MAX_ATTEMPTS = 3            # per chunk; only 429 / 5xx / network errors are retried
RETRYABLE_STATUS = {429, 500, 502, 503, 504}

CUT_SEARCH = 20.0           # look this far back from a chunk boundary for a pause to cut at
CONTEXT_CHARS = 200         # previous chunk text passed as the prompt
GAP_MIN_SECONDS = 1.5       # a word-less stretch at least this long...
GAP_MIN_SPEECH = 0.5        # ...with at least this much speech in it is transcribed again
GAP_PAD = 0.3               # context either side of a re-checked gap
GAP_MAX_RETRIES = 12        # per chunk, to bound cost on noisy audio (music, crowds)

# Same priming as the Studio engine (studio.py) so Hindi/Hinglish come back in the expected script
PROMPTS = {
    "hinglish": "Namaste dosto, ye video reels, shorts aur captions ke baare mein hai.",
    "hi": "नमस्ते दोस्तों, यह वीडियो रील्स और कैप्शन के बारे में है।",
}

# verbose_json may name the language ("english") rather than give its code
LANGUAGE_NAMES = {
    "english": "en", "hindi": "hi", "punjabi": "pa", "tamil": "ta", "telugu": "te", "bengali": "bn",
    "marathi": "mr", "gujarati": "gu", "kannada": "kn", "malayalam": "ml", "urdu": "ur",
    "spanish": "es", "french": "fr", "german": "de", "portuguese": "pt", "arabic": "ar",
}


class CueitoError(RuntimeError):
    """Cueito could not produce a transcript; the caller should fall back to Modal."""


def enabled():
    return bool(CUEITO_API_KEY)


def check():
    """Authenticated reachability check used at worker start. Raises CueitoError."""
    try:
        response = requests.get(f"{CUEITO_BASE_URL}/models/{CUEITO_MODEL}", headers=_headers(), timeout=10)
    except requests.RequestException as e:
        raise CueitoError(f"Cueito is not reachable ({e})") from e
    if response.status_code != 200:
        raise CueitoError(f"Cueito check failed: {_describe_error(response)}")


def transcribe(audio_path, language, on_progress=None):
    """
    audio_path: 16 kHz mono WAV. language: "auto", "hi", "en", ... or "hinglish".
    Returns (segments, detected_language). Hinglish romanization is left to the caller.

    Whisper-family models (wapi-v1 is Whisper large-v3) lose words in three ways, handled here:
      * a word spoken across a chunk boundary is cut in half -> chunks end at the quietest moment
        near the boundary, never mid-word;
      * long-form decoding sometimes skips a stretch of speech -> every gap with speech in it but
        no words is transcribed again on its own and merged back in;
      * each chunk starts without context -> the end of the previous chunk's text is passed as
        the prompt (Cueito's recommended way to keep continuity).
    """
    voice = _VoiceMap(audio_path)
    duration = voice.duration
    segments, detected, previous_text = [], None, ""
    with tempfile.TemporaryDirectory(prefix="cueito_") as tmp:
        offset, index = 0.0, 0
        while offset < duration - 0.05:
            end = voice.cut_point(offset + CUEITO_CHUNK_SECONDS) if offset + CUEITO_CHUNK_SECONDS < duration else duration
            chunk = Path(tmp) / f"chunk_{index:03d}.mp3"
            _encode_chunk(audio_path, chunk, offset, end - offset)
            result = _transcribe_chunk(chunk, language, previous_text)
            chunk_segments = _to_segments(result, offset)
            detected = detected or _language_code(result.get("language"))
            chunk_segments += _recover_gaps(audio_path, voice, chunk_segments, offset, end, language, Path(tmp), index)
            segments.extend(chunk_segments)
            previous_text = " ".join(s["text"] for s in chunk_segments)[-CONTEXT_CHARS:]
            offset = end
            index += 1
            if on_progress:
                on_progress(offset)

    segments.sort(key=lambda s: s["start"])
    for i, seg in enumerate(segments, 1):
        seg["id"] = f"seg_{i}"
    fallback = "hi" if language == "hinglish" else (None if language == "auto" else language)
    return segments, detected or fallback or "en"


# --- Missed-speech recovery -------------------------------------------------------------------

def _recover_gaps(audio_path, voice, segments, chunk_start, chunk_end, language, tmp, index):
    """Re-transcribe stretches inside the chunk where someone is talking but no word came back."""
    covered = sorted((w["start"], w["end"]) for s in segments for w in s["words"])
    gaps, cursor = [], chunk_start
    for start, end in covered + [(chunk_end, chunk_end)]:
        if start - cursor >= GAP_MIN_SECONDS and voice.speech_seconds(cursor, start) >= GAP_MIN_SPEECH:
            gaps.append((cursor, start))
        cursor = max(cursor, end)
    recovered = []
    for n, (gap_start, gap_end) in enumerate(gaps[:GAP_MAX_RETRIES]):
        clip_start = max(chunk_start, gap_start - GAP_PAD)
        clip_end = min(chunk_end, gap_end + GAP_PAD)
        clip = tmp / f"gap_{index:03d}_{n:02d}.mp3"
        try:
            _encode_chunk(audio_path, clip, clip_start, clip_end - clip_start)
            result = _transcribe_chunk(clip, language)
        except CueitoError as e:
            print(f"[Cueito] Could not re-check {gap_start:.1f}-{gap_end:.1f}s: {e}")
            continue
        for seg in _to_segments(result, clip_start):
            # keep only words that really fall in the gap (the padding overlaps words we already have)
            words = [w for w in seg["words"] if gap_start - 0.05 <= (w["start"] + w["end"]) / 2 <= gap_end + 0.05]
            if not words:
                continue
            recovered.append({
                "start": words[0]["start"], "end": words[-1]["end"],
                "text": " ".join(w["word"] for w in words), "words": words,
            })
    if recovered:
        found = sum(len(s["words"]) for s in recovered)
        print(f"[Cueito] Recovered {found} missed words from {len(gaps)} gap(s) in chunk {index}")
    return recovered


class _VoiceMap:
    """Per-frame loudness of the WAV, for silence-aware chunk cuts and spotting missed speech."""

    FRAME = 0.02  # seconds

    def __init__(self, path):
        with wave.open(str(path), "rb") as wav:
            rate, width, channels = wav.getframerate(), wav.getsampwidth(), wav.getnchannels()
            raw = wav.readframes(wav.getnframes())
        dtype = {1: np.uint8, 2: np.int16, 4: np.int32}.get(width, np.int16)
        samples = np.frombuffer(raw, dtype=dtype).astype(np.float32)
        if width == 1:
            samples -= 128.0
        if channels > 1:
            samples = samples[: len(samples) // channels * channels].reshape(-1, channels).mean(axis=1)
        samples /= float(2 ** (8 * width - 1))
        self.duration = len(samples) / float(rate)
        hop = max(1, int(rate * self.FRAME))
        frames = samples[: len(samples) // hop * hop].reshape(-1, hop) if len(samples) >= hop else samples.reshape(1, -1)
        self.db = 20 * np.log10(np.sqrt(np.mean(frames ** 2, axis=1)) + 1e-9)
        # speech = clearly above this recording's own noise floor (and not near-digital silence)
        floor = float(np.percentile(self.db, 15)) if len(self.db) else -90.0
        self.voiced = self.db > max(floor + 12.0, -50.0)

    def _frames(self, start, end):
        return int(max(0.0, start) / self.FRAME), int(max(0.0, end) / self.FRAME)

    def speech_seconds(self, start, end):
        a, b = self._frames(start, end)
        return float(self.voiced[a:b].sum()) * self.FRAME

    def cut_point(self, target):
        """The quietest 0.3 s in the CUT_SEARCH seconds before target: where the chunk ends."""
        a, b = self._frames(target - CUT_SEARCH, target)
        window = self.db[a:b]
        if len(window) < 16:
            return target
        smooth = np.convolve(window, np.ones(15) / 15, mode="valid")
        return (a + int(np.argmin(smooth)) + 7) * self.FRAME


# --- Missing word timings ---------------------------------------------------------------------

def _spread_words(text, start, end):
    """Evenly timed words for a segment that came back with text but no word timestamps."""
    tokens = text.split()
    if not tokens:
        return []
    total = sum(len(t) for t in tokens) or 1
    out, t = [], start
    for token in tokens:
        d = (end - start) * len(token) / total
        out.append({"word": token, "start": round(t, 2), "end": round(t + d, 2)})
        t += d
    return out


# --- HTTP -------------------------------------------------------------------------------------

def _headers():
    return {"Authorization": f"Bearer {CUEITO_API_KEY}"}


def _transcribe_chunk(chunk_path, language, previous_text=""):
    data = [
        ("model", CUEITO_MODEL),
        ("response_format", "verbose_json"),
        ("temperature", "0"),
        ("timestamp_granularities[]", "segment"),
        ("timestamp_granularities[]", "word"),
    ]
    api_language = "hi" if language == "hinglish" else language
    if api_language and api_language != "auto":
        data.append(("language", api_language))
    prompt = " ".join(p for p in (PROMPTS.get(language, ""), previous_text.strip()) if p)
    if prompt:
        data.append(("prompt", prompt[-2000:]))  # Cueito's prompt limit

    last_error = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            with open(chunk_path, "rb") as fh:
                response = requests.post(
                    f"{CUEITO_BASE_URL}/audio/transcriptions",
                    headers=_headers(),
                    data=data,
                    # the filename extension tells Cueito the format
                    files={"file": (chunk_path.name, fh, "audio/mpeg")},
                    timeout=(10, CUEITO_TIMEOUT_SECONDS),
                )
        except requests.RequestException as e:
            last_error = f"network error: {e}"
        else:
            if response.status_code == 200:
                try:
                    return response.json()
                except ValueError as e:
                    raise CueitoError("Cueito returned a response that is not JSON") from e
            last_error = _describe_error(response)
            if response.status_code not in RETRYABLE_STATUS:
                raise CueitoError(last_error)
            if attempt < MAX_ATTEMPTS:
                time.sleep(_retry_delay(response, attempt))
                continue
            break
        if attempt < MAX_ATTEMPTS:
            time.sleep(_retry_delay(None, attempt))
    raise CueitoError(f"Cueito failed after {MAX_ATTEMPTS} attempts ({last_error})")


def _retry_delay(response, attempt):
    if response is not None:
        try:
            return min(30.0, float(response.headers.get("retry-after", "")))
        except ValueError:
            pass
    return min(30.0, 2 ** attempt) + random.uniform(0, 1)


def _describe_error(response):
    request_id = response.headers.get("x-request-id", "-")
    try:
        err = response.json().get("error", {})
        detail = f"{err.get('code') or err.get('type')}: {err.get('message')}"
    except ValueError:
        detail = response.text[:200]
    return f"HTTP {response.status_code} {detail} (request {request_id})"


# --- Response -> CapFlow segments -------------------------------------------------------------

def _to_segments(result, offset):
    """verbose_json gives top-level segments and words. Words are attached to the segment they fall in."""
    raw_segments = [s for s in (result.get("segments") or []) if str(s.get("text", "")).strip()]
    raw_words = [w for w in (result.get("words") or []) if str(w.get("word", "")).strip()]

    if not raw_segments and raw_words:
        raw_segments = [{"start": raw_words[0]["start"], "end": raw_words[-1]["end"], "text": result.get("text", "")}]

    buckets = [[] for _ in raw_segments]
    seg_index = 0
    for w in raw_words:
        midpoint = (float(w["start"]) + float(w["end"])) / 2
        while seg_index < len(raw_segments) - 1 and midpoint >= float(raw_segments[seg_index]["end"]):
            seg_index += 1
        buckets[seg_index].append(w)

    segments = []
    for seg, words in zip(raw_segments, buckets):
        out_words = []
        for w in words:
            word = {
                "word": str(w["word"]).strip(),
                "start": round(offset + float(w["start"]), 2),
                "end": round(offset + float(w["end"]), 2),
            }
            if w.get("confidence") is not None:
                word["confidence"] = round(float(w["confidence"]), 2)
            out_words.append(word)
        text = str(seg.get("text") or "").strip() or " ".join(w["word"] for w in out_words)
        start, end = round(offset + float(seg["start"]), 2), round(offset + float(seg["end"]), 2)
        if not out_words:
            # text without word timings would vanish from word-level captions: time it evenly
            out_words = _spread_words(text, start, end)
        segments.append({"id": "", "start": start, "end": end, "text": text, "words": out_words})
    return segments


def _language_code(value):
    if not value:
        return None
    value = str(value).strip().lower()
    value = LANGUAGE_NAMES.get(value, value)
    return value.split("-")[0] or None


# --- Audio ------------------------------------------------------------------------------------

def _encode_chunk(wav_path, out_path, offset, length):
    """Mono 64 kbps MP3 (~4.8 MB per 10 min), well under Cueito's 25 MB upload limit."""
    cmd = [
        "ffmpeg", "-y", "-ss", f"{offset:.3f}", "-t", f"{length:.3f}", "-i", str(wav_path),
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k", str(out_path),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if result.returncode != 0:
        tail = (result.stderr or "").strip().splitlines()[-1:] or [f"exit code {result.returncode}"]
        raise CueitoError(f"Could not prepare audio for Cueito: {tail[0]}")
