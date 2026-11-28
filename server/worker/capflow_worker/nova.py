"""
"CapFlow Nova" engine: Qwen3-ASR for recognition + Qwen3-ForcedAligner for word timing.

The audio is cut into chunks at quiet moments (for progress reporting and to stay inside the
aligner's 3-minute window). Each chunk is recognised, then its words are aligned to the audio.
The aligner only supports some languages; for others (notably Hindi) we align a romanized copy
of the text, which the aligner reads as Latin-script speech, and keep the original words.
If alignment fails or doesn't line up, words are spread over the chunk by length instead.

Runs inside the Modal GPU container (see modal_app.py), so it must not import the worker's
config/db modules.
"""
import re
import unicodedata

import numpy as np

from .hinglish import devanagari_to_hinglish

SAMPLE_RATE = 16000
CHUNK_SECONDS = 90           # target chunk length; must stay under the aligner's 180 s limit
CHUNK_SEARCH_SECONDS = 8     # look this far around the target for the quietest cut point
MIN_CHUNK_SECONDS = 1.0
SEGMENT_MAX_WORDS = 14
SEGMENT_GAP_SECONDS = 0.7
SENTENCE_END = re.compile(r"[.!?।॥]$")

# CapFlow language code -> the model's language name (None = auto-detect)
LANGUAGE_NAMES = {
    "hi": "Hindi", "hinglish": "Hindi", "en": "English", "es": "Spanish", "fr": "French", "de": "German",
    "it": "Italian", "pt": "Portuguese", "ja": "Japanese", "ko": "Korean", "ru": "Russian", "ar": "Arabic",
}
LANGUAGE_CODES = {name: code for code, name in LANGUAGE_NAMES.items() if code != "hinglish"}
# Languages the forced aligner supports natively
ALIGNER_LANGUAGES = {"Chinese", "English", "Cantonese", "French", "German", "Italian", "Japanese", "Korean",
                     "Portuguese", "Russian", "Spanish"}


def load_model(model_path, aligner_path, device="cuda:0"):
    import torch
    from qwen_asr import Qwen3ASRModel

    dtype = torch.bfloat16 if device.startswith("cuda") else torch.float32
    print(f"[Nova] Loading model from {model_path} on {device}...")
    return Qwen3ASRModel.from_pretrained(
        model_path,
        dtype=dtype,
        device_map=device,
        max_inference_batch_size=4,
        max_new_tokens=1024,
        forced_aligner=aligner_path,
        forced_aligner_kwargs=dict(dtype=dtype, device_map=device),
    )


def transcribe(model, audio, language):
    """
    audio: float32 mono 16 kHz numpy array.
    Yields {"progress": seconds_done} after each chunk, then {"segments": [...], "language": code}.
    """
    language_name = LANGUAGE_NAMES.get(language)  # None -> auto-detect
    words, detected = [], []

    for start, end in _chunks(audio):
        chunk = audio[start:end]
        offset = start / SAMPLE_RATE
        result = model.transcribe(audio=(chunk, SAMPLE_RATE), language=language_name)[0]
        text = (result.text or "").strip()
        chunk_language = language_name or (result.language or "").split(",")[0].strip()
        if chunk_language:
            detected.append(chunk_language)
        if text:
            words.extend(_timed_words(model, chunk, text, chunk_language, offset))
        yield {"progress": end / SAMPLE_RATE}

    detected_name = max(set(detected), key=detected.count) if detected else (language_name or "")
    yield {
        "segments": _segments(words),
        "language": LANGUAGE_CODES.get(detected_name, language if language != "auto" else "auto"),
    }


def _chunks(audio):
    """(start, end) sample ranges of about CHUNK_SECONDS, cut at the quietest nearby moment."""
    total = len(audio)
    target, search = CHUNK_SECONDS * SAMPLE_RATE, CHUNK_SEARCH_SECONDS * SAMPLE_RATE
    frame = SAMPLE_RATE // 50  # 20 ms
    start = 0
    while start < total:
        if total - start <= target + search:
            end = total
        else:
            lo, hi = start + target - search, start + target + search
            window = audio[lo:hi]
            frames = len(window) // frame
            energy = np.square(window[: frames * frame].reshape(frames, frame)).mean(axis=1)
            end = lo + int(np.argmin(energy)) * frame + frame // 2
        if (end - start) >= MIN_CHUNK_SECONDS * SAMPLE_RATE or end == total:
            yield start, end
        start = end


def _clean(token):
    """Same rule the aligner uses to tokenize: keep letters, digits and apostrophes."""
    return "".join(c for c in token if c == "'" or unicodedata.category(c)[0] in "LN")


def _timed_words(model, chunk, text, language_name, offset):
    tokens = text.split()
    # The aligner drops tokens with no letters/digits (e.g. "—"); glue those onto the previous word
    words = []
    for token in tokens:
        if words and not _clean(token):
            words[-1] += " " + token
        else:
            words.append(token)

    if language_name in ALIGNER_LANGUAGES:
        align_text, align_language = " ".join(words), language_name
    else:
        # Unsupported script for the aligner: align a romanized copy, word for word
        align_text = " ".join(devanagari_to_hinglish(w) or w for w in words)
        align_language = "English"

    times = None
    try:
        aligned = model.forced_aligner.align(audio=(chunk, SAMPLE_RATE), text=align_text, language=align_language)
        items = list(aligned[0] if isinstance(aligned, list) else aligned)
        if len(items) == sum(1 for w in words if _clean(devanagari_to_hinglish(w) or w)):
            times = [(float(i.start_time), float(i.end_time)) for i in items]
    except Exception as e:  # noqa: BLE001 - alignment is best-effort; fall back to even spacing
        print(f"[Worker] Nova alignment fell back to even spacing: {e}")

    if times is None:
        times = _even_times(words, len(chunk) / SAMPLE_RATE)
    else:
        times = _fill_unaligned(words, times)

    return [
        {"word": word, "start": round(offset + s, 2), "end": round(offset + max(e, s + 0.05), 2), "confidence": None}
        for word, (s, e) in zip(words, times)
    ]


def _fill_unaligned(words, times):
    """Map aligner times back onto words, giving any word the aligner skipped its neighbour's time."""
    result, it = [], iter(times)
    last = (0.0, 0.0)
    for word in words:
        if _clean(devanagari_to_hinglish(word) or word):
            last = next(it, last)
        result.append(last)
    return result


def _even_times(words, duration):
    weights = [len(w) + 1 for w in words]
    total, t, times = float(sum(weights)), 0.0, []
    for weight in weights:
        span = duration * weight / total
        times.append((t, t + span))
        t += span
    return times


def _segments(words):
    """Group words into caption segments at sentence ends, pauses, or a maximum length."""
    segments, current = [], []

    def close():
        if current:
            segments.append({
                "id": f"seg_{len(segments) + 1}",
                "start": current[0]["start"],
                "end": current[-1]["end"],
                "text": " ".join(w["word"] for w in current),
                "words": [{k: v for k, v in w.items() if v is not None} for w in current],
            })
            current.clear()

    for word in words:
        if current and (word["start"] - current[-1]["end"] > SEGMENT_GAP_SECONDS or len(current) >= SEGMENT_MAX_WORDS):
            close()
        current.append(word)
        if SENTENCE_END.search(word["word"]):
            close()
    close()
    return segments
