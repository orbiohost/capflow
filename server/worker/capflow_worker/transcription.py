"""
Speech-to-text, plus Hinglish transliteration and titles.

Cueito (cueito.py, hosted API) is tried first when CUEITO_API_KEY is set. If it fails or is
unreachable, the cloud GPU engines on Modal are used:

  studio -> faster-whisper large-v3   (studio.py, runs on Modal)
  nova   -> Qwen3-ASR + forced aligner (nova.py, runs on Modal)

Nothing is transcribed on this machine: the extracted 16 kHz WAV is sent to the deployed
Modal app (modal_app.py) and caption segments come back. Both engines return the same
segment/word structure, so everything downstream is engine-agnostic.
"""
import re
from functools import lru_cache
from pathlib import Path

from . import cueito
from .config import ENGINE_NOVA, ENGINE_STUDIO, MODAL_APP_NAME, engine_id
from .hinglish import devanagari_to_hinglish

VIDEO_EXTENSIONS = (".mp4", ".mov", ".webm", ".mkv", ".avi", ".flv", ".wmv")

# Engine id -> class name in modal_app.py
MODAL_CLASSES = {ENGINE_STUDIO: "Studio", ENGINE_NOVA: "Nova"}


class CloudEngineError(RuntimeError):
    """The Modal app is not deployed, not reachable, or returned nothing."""


@lru_cache(maxsize=None)
def _remote_engine(engine):
    import modal

    return modal.Cls.from_name(MODAL_APP_NAME, MODAL_CLASSES[engine])()


def check_cloud_engines():
    """Fail fast at worker start if Modal credentials or the deployed app are missing."""
    import modal

    for engine, class_name in MODAL_CLASSES.items():
        try:
            modal.Cls.from_name(MODAL_APP_NAME, class_name).hydrate()
        except Exception as e:  # noqa: BLE001 - report every kind of setup problem the same way
            raise CloudEngineError(
                f"Cloud engine '{class_name}' of Modal app '{MODAL_APP_NAME}' is not available ({e}). "
                "Run `modal token new` once, then `modal deploy modal_app.py` from server/worker."
            ) from e


def transcribe(audio_path, language, engine=ENGINE_STUDIO, on_progress=None):
    """
    Transcribe a 16 kHz mono WAV file into caption segments with word timestamps.

    language: "auto", "hi", "en", ... or "hinglish" (Hindi speech written in Roman letters).
    on_progress(seconds_transcribed) is called as the cloud engine reports progress.
    Returns (segments, detected_language).
    """
    language = (language or "auto").lower()
    engine = engine_id(engine)

    segments, detected = None, None
    if cueito.enabled():
        try:
            segments, detected = cueito.transcribe(audio_path, language, on_progress=on_progress)
            print(f"[Worker] Transcribed with Cueito ({len(segments)} segments)")
        except Exception as e:  # noqa: BLE001 - any Cueito problem falls back to Modal
            print(f"[Worker] Cueito transcription failed, falling back to Modal ({engine}): {e}")
            segments = None
    if segments is None:
        segments, detected = _transcribe_modal(audio_path, language, engine, on_progress)

    if language == "hinglish":
        segments = romanize_segments(segments)
    return segments, detected


def _transcribe_modal(audio_path, language, engine, on_progress):
    wav = Path(audio_path).read_bytes()
    result = None
    for event in _remote_engine(engine).transcribe.remote_gen(wav, language):
        if "progress" in event:
            if on_progress:
                on_progress(event["progress"])
        else:
            result = event
    if result is None:
        raise CloudEngineError("The cloud speech engine finished without returning a transcript")
    return result["segments"], result["language"]


def romanize_segments(segments):
    """Devanagari captions -> Hinglish, word by word (timing unchanged)."""
    return [
        {**seg, "text": to_hinglish(seg["text"]), "words": [{**w, "word": to_hinglish(w["word"])} for w in seg["words"]]}
        for seg in segments
    ]


def to_hinglish(text):
    """Transliterate Devanagari to readable Roman Hindi ("नमस्ते" -> "namaste")."""
    return devanagari_to_hinglish(text).strip()


def generate_title(segments, current_title=""):
    """
    Keep a real title as-is. If the title is a raw filename or placeholder,
    build a short one from the first spoken sentence.
    """
    current = (current_title or "").strip()
    lowered = current.lower()
    is_placeholder = not current or lowered.startswith(("untitled", "upload_")) or lowered.endswith(VIDEO_EXTENSIONS)
    if not is_placeholder:
        return current

    full_text = " ".join(s.get("text", "") for s in segments).strip()
    if not full_text:
        from_filename = re.sub(r"\.[a-zA-Z0-9]+$", "", current).replace("_", " ").replace("-", " ")
        return from_filename.strip().title() or "CapFlow Reel"

    first_sentence = re.split(r"[.!?\n\r]", full_text)[0].strip()
    words = first_sentence.split()
    if len(words) > 8:
        title = " ".join(words[:7]) + "..."
    elif len(words) >= 2:
        title = " ".join(words)
    else:
        title = full_text[:45]

    title = re.sub(r"^[^\w\s]+|[^\w\s.?!]+$", "", title).strip()
    if title:
        title = title[0].upper() + title[1:]
    return title or "CapFlow Reel"
