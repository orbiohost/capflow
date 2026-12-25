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
import re
import subprocess
import tempfile
import threading
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import requests

from .config import CUEITO_API_KEY, CUEITO_BASE_URL, CUEITO_CHUNK_SECONDS, CUEITO_MODEL, CUEITO_TIMEOUT_SECONDS
from .scripts import fix_segments

MAX_ATTEMPTS = 3            # per chunk; only 429 / 5xx / network errors are retried
MAX_PARALLEL = 8            # pieces in flight at once, at most
PARALLEL_PIECE_SECONDS = 120.0  # piece length when pieces run side by side
RETRYABLE_STATUS = {429, 500, 502, 503, 504}

CUT_SEARCH = 20.0           # look this far back from a chunk boundary for a pause to cut at
CONTEXT_CHARS = 200         # previous chunk text passed as the prompt
GAP_MIN_SECONDS = 1.5       # a word-less stretch at least this long...
GAP_MIN_SPEECH = 0.5        # ...with at least this much speech in it is transcribed again
GAP_LONG_SECONDS = 3.0      # a word-less stretch this long that isn't silent is re-checked as well
GAP_PAD = 0.3               # context either side of a re-checked gap
GAP_MAX_RETRIES = 12        # per chunk, to bound cost on noisy audio (music, crowds)

# Auto-detect: short pieces so each gets its own language (Whisper detects once per request)
AUTO_PIECE_SECONDS = 30.0
AUTO_CUT_SEARCH = 8.0
# an "English" piece is re-checked in an Indian language when its worst segment scores below
# this (translations of Hindi/Punjabi score about -0.6 to -1.0, real English about -0.1 to -0.3)...
TRANSLATION_LOGPROB = -0.45
# ...or when the detector itself was unsure
AUTO_SURE_PROBABILITY = 0.8
INDIC_LANGUAGES = {"hi", "pa", "ur", "bn", "mr", "gu", "ta", "te", "kn", "ml", "ne"}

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


class CueitoRefused(CueitoError):
    """HTTP 400: Cueito does not take the request as it is."""


def enabled():
    return bool(CUEITO_API_KEY)


def check(model=None):
    """Does Cueito take the key and the model? Used at worker start. Raises CueitoError."""
    try:
        response = requests.get(f"{CUEITO_BASE_URL}/models/{model or CUEITO_MODEL}", headers=_headers(), timeout=10)
    except requests.RequestException as e:
        raise CueitoError(f"Cueito is not reachable ({e})") from e
    if response.status_code != 200:
        raise CueitoError(f"Cueito check failed: {_describe_error(response)}")


def _plan_pieces(voice, piece_seconds, search):
    """[(start, end)] covering the whole recording, each cut at a pause near piece_seconds."""
    pieces, offset = [], 0.0
    while offset < voice.duration - 0.05:
        # the last piece absorbs a short remainder instead of leaving a tiny piece to misdetect
        if offset + piece_seconds + search >= voice.duration:
            end = voice.duration
        else:
            end = voice.cut_point(offset + piece_seconds, search)
            if end <= offset + 1.0:  # no usable pause found: cut where planned
                end = offset + piece_seconds
        pieces.append((offset, end))
        offset = end
    return pieces


def transcribe(audio_path, language, on_progress=None, model=None, parallel=1):
    """
    audio_path: 16 kHz mono WAV. language: "auto", "hi", "en", ... or "hinglish".
    model: Cueito model id (default CUEITO_MODEL). parallel: pieces sent at once (1-8).
    on_progress(seconds_done) after each piece. Returns (segments, detected_language).
    Hinglish comes back with English words in English ("service center") and Hindi in Devanagari;
    romanization is left to the caller.

    Speed: the recording is cut into pieces at pauses up front, and with parallel > 1 they are
    transcribed side by side (a 10 min video is ~5 pieces of 2 min, all at once, instead of
    two 5 min pieces one after the other). The price is the carried-over prompt (below): side
    by side, a piece can't see the text before it. parallel = 1 keeps the old, sequential way.

    Whisper-family models (as wapi-core is) lose words in three ways, handled here:
      * a word spoken across a chunk boundary is cut in half -> chunks end at the quietest moment
        near the boundary, never mid-word;
      * long-form decoding sometimes skips a stretch of speech -> every gap with speech in it but
        no words is transcribed again on its own and merged back in;
      * each chunk starts without context -> the end of the previous chunk's text is passed as
        the prompt (Cueito's recommended way to keep continuity).

    Auto-detect is handled per piece: Whisper picks ONE language per request from its opening
    seconds, so a video that starts in English was transcribed as English throughout and its
    Hindi / Punjabi lines came back translated into English or garbled. With language "auto" the
    audio goes in short pieces (cut at pauses), each detected on its own. A piece judged English
    whose confidence looks like a translation is retried in the video's main Indian language and
    the better-scoring result is kept. Cueito bills per second of audio, so short pieces cost the
    same; only suspicious pieces are sent twice.
    """
    model = model or CUEITO_MODEL
    parallel = max(1, min(MAX_PARALLEL, int(parallel or 1)))
    voice = _VoiceMap(audio_path)
    duration = voice.duration
    auto = language == "auto"
    if auto:
        piece_seconds, search = AUTO_PIECE_SECONDS, AUTO_CUT_SEARCH
    elif parallel > 1:
        # pieces run side by side, so shorter ones finish sooner (Cueito bills per second either way)
        piece_seconds = min(CUEITO_CHUNK_SECONDS, PARALLEL_PIECE_SECONDS)
        search = min(CUT_SEARCH, piece_seconds / 4)
    else:
        piece_seconds, search = CUEITO_CHUNK_SECONDS, CUT_SEARCH
    pieces = _plan_pieces(voice, piece_seconds, search)

    lock = threading.Lock()
    seconds_by_language = {}
    health = {"gaps": True}  # gap re-checks stop for this job after one fails
    state = {"done": 0.0}

    with tempfile.TemporaryDirectory(prefix="cueito_") as tmp:
        tmp = Path(tmp)

        def run_piece(index, start, end, previous_text=""):
            chunk = tmp / f"chunk_{index:03d}.mp3"
            _encode_chunk(audio_path, chunk, start, end - start)
            if auto:
                # no carried-over prompt: text in the previous piece's language would bias this one
                with lock:
                    known = dict(seconds_by_language)
                result, piece_language = _transcribe_auto(chunk, voice, start, end, known, model)
            else:
                result = _transcribe_chunk(chunk, language, previous_text, model)
                piece_language = "hi" if language == "hinglish" else language
            piece_segments = _to_segments(result, start)
            # missed stretches are re-checked in the language this piece turned out to be
            gap_language = language if not auto else (piece_language or "auto")
            piece_segments += _recover_gaps(audio_path, voice, piece_segments, start, end, gap_language, tmp, index, health, model)
            for seg in piece_segments:
                seg["language"] = piece_language
            with lock:
                if piece_language and piece_segments:
                    seconds_by_language[piece_language] = seconds_by_language.get(piece_language, 0.0) + (end - start)
                state["done"] += end - start
                done = state["done"]
            if on_progress:
                on_progress(done)
            return piece_segments

        segments = []
        if parallel == 1:
            # one by one: each piece gets the end of the previous one's text as its prompt
            previous_text = ""
            for index, (start, end) in enumerate(pieces):
                piece_segments = run_piece(index, start, end, previous_text)
                segments.extend(piece_segments)
                previous_text = " ".join(s["text"] for s in piece_segments)[-CONTEXT_CHARS:]
        else:
            with ThreadPoolExecutor(max_workers=min(parallel, len(pieces) or 1), thread_name_prefix="cueito") as pool:
                futures = [pool.submit(run_piece, i, start, end) for i, (start, end) in enumerate(pieces)]
                try:
                    for future in futures:
                        segments.extend(future.result())
                except BaseException:
                    # one piece failed for good: don't pay for the rest, the caller falls back
                    for future in futures:
                        future.cancel()
                    raise
        print(f"[Cueito] {len(pieces)} piece(s) of ~{piece_seconds:.0f}s, {parallel} at a time")

    segments.sort(key=lambda s: s["start"])
    # stray letters from a neighbouring script (a Devanagari word in a Punjabi line, ...) -> the line's script
    segments = fix_segments(segments)
    for i, seg in enumerate(segments, 1):
        seg["id"] = f"seg_{i}"
        seg.pop("language", None)
    detected = max(seconds_by_language, key=seconds_by_language.get) if seconds_by_language else None
    if auto and len(seconds_by_language) > 1:
        print(f"[Cueito] Languages by piece: " + ", ".join(f"{k} {v:.0f}s" for k, v in seconds_by_language.items()))
    fallback = "hi" if language == "hinglish" else (None if auto else language)
    return segments, detected or fallback or "en"


# --- Per-piece language for auto-detect -------------------------------------------------------

def _transcribe_auto(chunk, voice, start, end, seconds_by_language, model=None):
    """
    Transcribe one short piece with automatic language detection, guarding against Whisper
    translating Indian-language speech into English. Returns (result, language_code).
    """
    result = _transcribe_chunk(chunk, "auto", model=model)
    lang = _language_code(result.get("language"))
    if lang != "en" or voice.speech_seconds(start, end) < 1.0:
        return result, lang
    # English with weak confidence = likely a translation of Hindi/Punjabi speech. Try the
    # video's main Indian language (Hindi if none seen yet) and keep whichever scores higher.
    prob = result.get("language_probability")
    worst = min((float(s.get("avg_logprob", 0.0)) for s in result.get("segments") or []), default=0.0)
    if worst >= TRANSLATION_LOGPROB and (prob is None or float(prob) >= AUTO_SURE_PROBABILITY):
        return result, lang
    # the video's main Indian language once one is known; before that, Hindi and Punjabi
    indic = {k: v for k, v in seconds_by_language.items() if k in INDIC_LANGUAGES}
    candidates = [max(indic, key=indic.get)] if indic else ["hi", "pa"]
    best, best_lang = result, lang
    for candidate in candidates:
        try:
            retry = _transcribe_chunk(chunk, candidate, model=model)
        except CueitoError as e:
            print(f"[Cueito] Could not re-check {start:.0f}-{end:.0f}s in {candidate}: {e}")
            break
        if _score(retry) > _score(best) + 0.05:
            best, best_lang = retry, candidate
    if best is not result:
        print(f"[Cueito] {start:.0f}-{end:.0f}s: '{best_lang}' fits better than English "
              f"({_score(best):.2f} vs {_score(result):.2f})")
    return best, best_lang


def _score(result):
    """Duration-weighted mean avg_logprob of a verbose_json result (higher = more confident)."""
    total = weight = 0.0
    for s in result.get("segments") or []:
        d = max(0.1, float(s.get("end", 0)) - float(s.get("start", 0)))
        total += float(s.get("avg_logprob", -1.0)) * d
        weight += d
    return total / weight if weight else -9.0


# --- Missed-speech recovery -------------------------------------------------------------------

def _recover_gaps(audio_path, voice, segments, chunk_start, chunk_end, language, tmp, index, health=None, model=None):
    """Re-transcribe stretches inside the chunk where someone is talking but no word came back."""
    covered = sorted((w["start"], w["end"]) for s in segments for w in s["words"])
    gaps, cursor = [], chunk_start
    for start, end in covered + [(chunk_end, chunk_end)]:
        gap = start - cursor
        # speech stands out from the noise floor; in a song the music is loud all the time, so a
        # long stretch that isn't silent is re-checked too (an instrumental break just comes back empty)
        if gap >= GAP_MIN_SECONDS and (
            voice.speech_seconds(cursor, start) >= GAP_MIN_SPEECH
            or (gap >= GAP_LONG_SECONDS and voice.loud_seconds(cursor, start) >= gap * 0.5)
        ):
            gaps.append((cursor, start))
        cursor = max(cursor, end)
    recovered = []
    health = health if health is not None else {"gaps": True}
    for n, (gap_start, gap_end) in enumerate(gaps[:GAP_MAX_RETRIES]):
        if not health["gaps"]:
            break
        clip_start = max(chunk_start, gap_start - GAP_PAD)
        clip_end = min(chunk_end, gap_end + GAP_PAD)
        clip = tmp / f"gap_{index:03d}_{n:02d}.mp3"
        try:
            _encode_chunk(audio_path, clip, clip_start, clip_end - clip_start)
            result = _transcribe_chunk(clip, language, model=model)
        except CueitoError as e:
            print(f"[Cueito] Could not re-check {gap_start:.1f}-{gap_end:.1f}s, skipping the other re-checks: {e}")
            health["gaps"] = False
            break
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

    def loud_seconds(self, start, end):
        """Seconds in [start, end) that aren't silence (music counts)."""
        a, b = self._frames(start, end)
        return float((self.db[a:b] > -45.0).sum()) * self.FRAME

    def cut_point(self, target, search=CUT_SEARCH):
        """The quietest 0.3 s in the `search` seconds before target: where the chunk ends."""
        a, b = self._frames(target - search, target)
        window = self.db[a:b]
        if len(window) < 16:
            return target
        smooth = np.convolve(window, np.ones(15) / 15, mode="valid")
        return (a + int(np.argmin(smooth)) + 7) * self.FRAME


# Whisper's stock phrases over music / silence (learned from subtitled video credits)
FILLER_PHRASES = {
    "thank you", "thank you very much", "thanks for watching", "thank you for watching", "thank you so much",
    "please subscribe", "subscribe to my channel", "like and subscribe", "bye", "bye bye", "you",
    "धन्यवाद", "शुक्रिया", "ਧੰਨਵਾਦ", "ਸ਼ੁਕਰੀਆ",
}


def _is_filler(seg):
    """A whole segment that is only a stock phrase the model flagged as unlikely speech, or very short."""
    # strip punctuation only (\W would also strip Indic vowel signs)
    text = re.sub(r"[.,!?;:\"'()\[\]…।॥¡¿-]", "", str(seg.get("text", "")).lower()).strip()
    text = re.sub(r"\s+", " ", text)
    if text not in FILLER_PHRASES:
        return False
    duration = float(seg.get("end", 0)) - float(seg.get("start", 0))
    return float(seg.get("no_speech_prob") or 0.0) >= 0.3 or duration <= 1.5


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


def _transcribe_chunk(chunk_path, language, previous_text="", model=None):
    if language != "hinglish":
        return _send_chunk(chunk_path, language, PROMPTS.get(language, ""), previous_text, model)
    # Cueito's own Hinglish keeps English words in English. As plain Hindi they often come back in
    # Devanagari, and romanized that reads "sarvis sentar"
    try:
        return _send_chunk(chunk_path, "hinglish", "", previous_text, model)
    except CueitoRefused as e:
        print(f"[Cueito] Hinglish was refused, transcribing as Hindi: {e}")
        return _send_chunk(chunk_path, "hi", PROMPTS["hinglish"], previous_text, model)


def _send_chunk(chunk_path, language, prompt, previous_text, model):
    data = [
        ("model", model or CUEITO_MODEL),
        ("response_format", "verbose_json"),
        ("temperature", "0"),
        ("timestamp_granularities[]", "segment"),
        ("timestamp_granularities[]", "word"),
    ]
    if language and language != "auto":
        data.append(("language", language))
    prompt = " ".join(p for p in (prompt, previous_text.strip()) if p)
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
        except requests.Timeout as e:
            # Cueito already had the full timeout to answer: it is stuck, retrying only adds minutes
            # before the Modal fallback takes over
            if isinstance(e, requests.ReadTimeout):
                raise CueitoError(f"Cueito did not answer within {CUEITO_TIMEOUT_SECONDS:.0f}s") from e
            last_error = f"network error: {e}"
        except requests.RequestException as e:
            last_error = f"network error: {e}"
        else:
            if response.status_code == 200:
                try:
                    return response.json()
                except ValueError as e:
                    raise CueitoError("Cueito returned a response that is not JSON") from e
            last_error = _describe_error(response)
            if response.status_code == 400:
                raise CueitoRefused(last_error)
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


# --- Response -> Framity segments -------------------------------------------------------------

def _to_segments(result, offset):
    """verbose_json gives top-level segments and words. Words are attached to the segment they fall in."""
    raw_segments = [s for s in (result.get("segments") or []) if str(s.get("text", "")).strip() and not _is_filler(s)]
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
