"""
Speech-to-text, plus Hinglish transliteration and titles.

Two providers, chosen in Admin -> Transcription (Setting "transcription", see load_settings):

  wapi  -> Cueito's hosted API (cueito.py), needs CUEITO_API_KEY
  modal -> the cloud GPU engines on Modal:
             studio -> faster-whisper large-v3   (studio.py)
             nova   -> Qwen3-ASR + forced aligner (nova.py)

The chosen provider runs first; with fallback on, the other one takes over when it fails.

Nothing is transcribed on this machine: the extracted 16 kHz WAV is sent to the deployed
Modal app (modal_app.py) and caption segments come back. Both engines return the same
segment/word structure, so everything downstream is engine-agnostic.
"""
import re
from functools import lru_cache
from pathlib import Path

from . import cueito, db
from .config import CUEITO_MODEL, ENGINE_NOVA, ENGINE_STUDIO, ENGINES, MODAL_APP_NAME, current_cueito_model, engine_id
from .hinglish import devanagari_to_hinglish

# file names that are placeholders for a title (see generate_title)
MEDIA_EXTENSIONS = (
    ".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".flv", ".wmv", ".3gp", ".ts", ".mts", ".m2ts", ".mpg", ".mpeg",
    ".mp3", ".m4a", ".aac", ".wav", ".ogg", ".oga", ".opus", ".flac", ".aif", ".aiff", ".wma", ".amr", ".caf",
)

PROVIDER_WAPI = "wapi"
PROVIDER_MODAL = "modal"
PROVIDER_NAMES = {PROVIDER_WAPI: "WAPI", PROVIDER_MODAL: "Modal GPU"}

# Admin -> Transcription. Keep in step with DEFAULT_TRANSCRIPTION in api/src/lib/settings.js.
DEFAULT_SETTINGS = {
    "provider": PROVIDER_WAPI,  # which service transcribes first
    "fallback": True,           # when it fails, the other one takes over
    "wapiModel": "",            # Cueito model id; empty = CUEITO_MODEL from .env
    "modalEngine": "user",      # "user" = the engine the uploader picked, or force "studio" / "nova"
    "parallel": 4,              # WAPI pieces transcribed at once (1 = one by one, with carried context)
}


def load_settings():
    """The admin's transcription settings, cleaned up, with defaults for anything unset."""
    saved = db.get_setting("transcription")
    s = {**DEFAULT_SETTINGS, **{k: v for k, v in saved.items() if k in DEFAULT_SETTINGS}}
    if s["provider"] not in PROVIDER_NAMES:
        s["provider"] = PROVIDER_WAPI
    s["fallback"] = s["fallback"] is not False
    if s["modalEngine"] not in ("user", *ENGINES):
        s["modalEngine"] = "user"
    try:
        s["parallel"] = max(1, min(8, int(s["parallel"])))
    except (TypeError, ValueError):
        s["parallel"] = DEFAULT_SETTINGS["parallel"]
    s["wapiModel"] = current_cueito_model(str(s["wapiModel"] or "").strip()[:64]) or CUEITO_MODEL
    return s


def provider_order(settings):
    """Providers to try, in order. WAPI without an API key is skipped (Modal still runs)."""
    first = settings["provider"]
    order = [first] + ([p for p in PROVIDER_NAMES if p != first] if settings["fallback"] else [])
    if not cueito.enabled() and PROVIDER_WAPI in order:
        if first == PROVIDER_WAPI:
            print("[Worker] WAPI is the chosen provider but CUEITO_API_KEY is not set: using Modal")
        order = [p for p in order if p != PROVIDER_WAPI] or [PROVIDER_MODAL]
    return order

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


def transcribe(audio_path, language, engine=ENGINE_STUDIO, on_progress=None, on_provider=None, settings=None):
    """
    Transcribe a 16 kHz mono WAV file into caption segments with word timestamps.

    language: "auto", "hi", "en", ... or "hinglish" (Hindi speech written in Roman letters).
    on_progress(seconds_transcribed) is called as the provider reports progress.
    on_provider(provider, settings) is called before each provider starts (also on a fallback).
    Returns (segments, detected_language).
    """
    language = (language or "auto").lower()
    settings = settings or load_settings()
    engine = engine_id(engine if settings["modalEngine"] == "user" else settings["modalEngine"])

    segments, detected, errors = None, None, []
    for provider in provider_order(settings):
        if on_provider:
            on_provider(provider, settings)
        try:
            if provider == PROVIDER_WAPI:
                segments, detected = cueito.transcribe(
                    audio_path, language, on_progress=on_progress, model=settings["wapiModel"], parallel=settings["parallel"],
                )
            else:
                segments, detected = _transcribe_modal(audio_path, language, engine, on_progress)
            print(f"[Worker] Transcribed with {PROVIDER_NAMES[provider]} ({len(segments)} segments)")
            break
        except Exception as e:  # noqa: BLE001 - any provider problem moves on to the next one
            print(f"[Worker] {PROVIDER_NAMES[provider]} transcription failed: {e}")
            errors.append(f"{PROVIDER_NAMES[provider]}: {e}")
            segments = None
    if segments is None:
        raise CloudEngineError("Transcription failed (" + " | ".join(errors) + ")")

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
    is_placeholder = not current or lowered.startswith(("untitled", "upload_")) or lowered.endswith(MEDIA_EXTENSIONS)
    if not is_placeholder:
        return current

    full_text = " ".join(s.get("text", "") for s in segments).strip()
    if not full_text:
        from_filename = re.sub(r"\.[a-zA-Z0-9]+$", "", current).replace("_", " ").replace("-", " ")
        return from_filename.strip().title() or "Framity Reel"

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
    return title or "Framity Reel"
