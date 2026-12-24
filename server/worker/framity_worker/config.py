"""Paths and environment settings shared by every worker module."""
import os
from pathlib import Path

from dotenv import load_dotenv

# server/worker/framity_worker/config.py -> server/ is two levels up.
# assets/ and .env live there, shared with the API.
BASE_DIR = Path(__file__).resolve().parents[2]

load_dotenv(BASE_DIR / ".env")

FONTS_DIR = BASE_DIR / "assets" / "fonts"

# Files live in S3 (see storage.py). Jobs only use WORK_DIR as scratch space, emptied after each job.
# It sits under BASE_DIR so FFmpeg filter paths can stay relative (see media._filter_path).
S3_BUCKET = os.environ.get("S3_BUCKET", "")
S3_REGION = os.environ.get("AWS_REGION", "")
S3_ENDPOINT = os.environ.get("S3_ENDPOINT", "")
WORK_DIR = BASE_DIR / ".work"

DATABASE_URL = os.environ.get("DATABASE_URL", "")
MONGODB_DB = os.environ.get("MONGODB_DB", "capflow")

# Speech engines. Users only ever see the branded names (server/shared/src/engines.js);
# the model behind each one is an implementation detail. Both run on Modal GPUs (modal_app.py).
ENGINE_STUDIO = "studio"   # faster-whisper large-v3
ENGINE_NOVA = "nova"       # Qwen3-ASR-1.7B + forced aligner
ENGINES = (ENGINE_STUDIO, ENGINE_NOVA)
DEFAULT_ENGINE = ENGINE_STUDIO
ENGINE_NAMES = {ENGINE_STUDIO: "Framity Studio", ENGINE_NOVA: "Framity Nova"}

# Name of the deployed Modal app (APP_NAME in modal_app.py). Modal credentials come from
# `modal token new` (~/.modal.toml) or MODAL_TOKEN_ID / MODAL_TOKEN_SECRET in the environment.
MODAL_APP_NAME = os.environ.get("MODAL_APP_NAME", "capflow-asr")

# An empty MODAL_TOKEN_* (e.g. a blank line in .env) would override the ~/.modal.toml login
for _key in ("MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET"):
    if not os.environ.get(_key, "").strip():
        os.environ.pop(_key, None)

# Cueito hosted transcription (https://cueito.com/docs). When CUEITO_API_KEY is set, it is
# tried first, and the Modal engines above are the fallback when it fails or is unreachable.
CUEITO_API_KEY = os.environ.get("CUEITO_API_KEY", "").strip()
CUEITO_BASE_URL = os.environ.get("CUEITO_BASE_URL", "https://api.cueito.com/v1").rstrip("/")


def current_cueito_model(name):
    """Cueito renamed wapi-v1: a setting with the old name means the new one (API: lib/cueito.js)."""
    return "wapi-core" if name == "wapi-v1" else name


CUEITO_MODEL = current_cueito_model(os.environ.get("CUEITO_MODEL", "").strip() or "wapi-core")
# Audio is sent in chunks of about this many seconds, each ending at a pause. Shorter chunks keep
# Whisper from skipping speech in long-form decoding and stay well inside the 120 s request limit.
CUEITO_CHUNK_SECONDS = float(os.environ.get("CUEITO_CHUNK_SECONDS", "300"))
CUEITO_TIMEOUT_SECONDS = float(os.environ.get("CUEITO_TIMEOUT_SECONDS", "150"))

# Caption translation (Hindi <-> English): NLLB-200 converted for CTranslate2
TRANSLATION_MODEL = os.environ.get("TRANSLATION_MODEL", "JustFrederik/nllb-200-distilled-600M-ct2-int8")
TRANSLATION_DEVICE = os.environ.get("TRANSLATION_DEVICE", "cpu")


def engine_id(value):
    """Stored Project.modelQuality -> engine id. Legacy values ("large-v3", None) mean Studio."""
    return value if value in ENGINES else DEFAULT_ENGINE


POLL_INTERVAL_SECONDS = 2

# A "processing" job with no progress update for this long is assumed abandoned
# (worker crashed / was OOM-killed) and is picked up again, at most MAX_JOB_ATTEMPTS times.
JOB_STALE_MINUTES = int(os.environ.get("JOB_STALE_MINUTES", "15"))
MAX_JOB_ATTEMPTS = int(os.environ.get("MAX_JOB_ATTEMPTS", "3"))


# FFmpeg encoder threads; 0 = use every core. On a small VPS shared with the web app,
# set e.g. FFMPEG_THREADS=2 so renders don't starve the site.
FFMPEG_THREADS = int(os.environ.get("FFMPEG_THREADS", "0"))


def add_local_ffmpeg_to_path():
    """On Windows, prefer a WinGet-installed Gyan.FFmpeg build (it ships with libass)."""
    winget_packages = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    for ffmpeg_exe in winget_packages.glob("Gyan.FFmpeg*/**/ffmpeg.exe"):
        os.environ["PATH"] = str(ffmpeg_exe.parent) + os.pathsep + os.environ.get("PATH", "")
        return


add_local_ffmpeg_to_path()
