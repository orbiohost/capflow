"""
Framity speech engines on Modal serverless GPUs (https://modal.com).

  Framity Studio -> faster-whisper large-v3 (batched, float16)
  Framity Nova   -> Qwen3-ASR-1.7B + Qwen3-ForcedAligner-0.6B (bfloat16)

Deploy from server/worker (once, and again whenever this file, studio.py or nova.py changes):

    modal deploy modal_app.py

Cost model: containers scale to zero. A GPU container starts only when a transcription job
arrives and shuts down SCALEDOWN_SECONDS after its last job, so you pay for GPU time while
transcribing plus a short idle tail - nothing while the site is idle. Model weights are baked
into the images at build time, so a cold start never re-downloads them.

Each engine gets the cheapest GPU it runs well on (Modal prices, per hour):
    Studio  T4  $0.59  faster-whisper float16 works on T4, so we use the cheapest card
    Nova    L4  $0.80  Qwen3-ASR runs in bfloat16, which the T4 can't do natively
The idle tail is billed at the full GPU rate, so it's kept short.

Deploy-time knobs (environment variables read when you run `modal deploy`):
    FRAMITY_STUDIO_GPU          GPUs for Studio, tried in order       (default "T4,L4")
    FRAMITY_NOVA_GPU            GPUs for Nova, tried in order         (default "L4,A10G")
    FRAMITY_SCALEDOWN_SECONDS   idle seconds before a container stops (default 20)
    FRAMITY_MAX_CONTAINERS      max parallel GPUs per engine, caps spend (default 3)
"""
import os

import modal

APP_NAME = "capflow-asr"


def _env(name):
    """FRAMITY_* setting, or its CAPFLOW_* name from before the rename."""
    return os.environ.get(name) or os.environ.get("CAPFLOW_" + name[len("FRAMITY_"):])


def _gpus(name, default):
    # Modal tries these in order, so a shortage of one type doesn't leave jobs waiting.
    # FRAMITY_GPU (the old single setting) still works as an override for both engines.
    value = _env(name) or _env("FRAMITY_GPU") or default
    return [g.strip() for g in value.split(",") if g.strip()]


STUDIO_GPU = _gpus("FRAMITY_STUDIO_GPU", "T4,L4")
NOVA_GPU = _gpus("FRAMITY_NOVA_GPU", "L4,A10G")
SCALEDOWN_SECONDS = int(_env("FRAMITY_SCALEDOWN_SECONDS") or "20")
MAX_CONTAINERS = int(_env("FRAMITY_MAX_CONTAINERS") or "3")
TIMEOUT_SECONDS = 10 * 60

MODELS_DIR = "/models"
STUDIO_REPO = "Systran/faster-whisper-large-v3"
NOVA_REPO = "Qwen/Qwen3-ASR-1.7B"
NOVA_ALIGNER_REPO = "Qwen/Qwen3-ForcedAligner-0.6B"


def _model_dir(repo):
    return f"{MODELS_DIR}/{repo}"


def download_studio_weights():
    from huggingface_hub import snapshot_download

    snapshot_download(STUDIO_REPO, local_dir=_model_dir(STUDIO_REPO))


def download_nova_weights():
    from huggingface_hub import snapshot_download

    for repo in (NOVA_REPO, NOVA_ALIGNER_REPO):
        snapshot_download(repo, local_dir=_model_dir(repo))


# CTranslate2 (faster-whisper) needs CUDA 12 + cuDNN 9 system libraries
studio_image = (
    modal.Image.from_registry("nvidia/cuda:12.4.1-cudnn-runtime-ubuntu22.04", add_python="3.12")
    .pip_install("faster-whisper==1.2.1", "numpy<3", "huggingface_hub")
    .env({"HF_HUB_DISABLE_PROGRESS_BARS": "1"})
    .run_function(download_studio_weights)
    .add_local_python_source("framity_worker")
)

# PyTorch wheels ship their own CUDA runtime, so a slim base is enough
nova_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("sox")
    .pip_install("torch==2.8.0", "qwen-asr==0.0.6", "numpy<3", "huggingface_hub")
    .env({"HF_HUB_DISABLE_PROGRESS_BARS": "1", "TOKENIZERS_PARALLELISM": "false"})
    .run_function(download_nova_weights)
    .add_local_python_source("framity_worker")
)

app = modal.App(APP_NAME)

GPU_OPTIONS = dict(
    scaledown_window=SCALEDOWN_SECONDS,
    min_containers=0,          # scale to zero: no GPU bill while nobody is transcribing
    max_containers=MAX_CONTAINERS,
    timeout=TIMEOUT_SECONDS,
)


def _decode_wav(data):
    """16 kHz mono 16-bit PCM WAV bytes (as made by media.extract_audio) -> float32 array."""
    import io
    import wave

    import numpy as np

    with wave.open(io.BytesIO(data), "rb") as wf:
        if (wf.getframerate(), wf.getnchannels(), wf.getsampwidth()) != (16000, 1, 2):
            raise ValueError("Expected 16 kHz mono 16-bit PCM WAV audio")
        frames = wf.readframes(wf.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


@app.cls(image=studio_image, gpu=STUDIO_GPU, **GPU_OPTIONS)
class Studio:
    @modal.enter()
    def load(self):
        from framity_worker import studio

        self.pipeline = studio.load_model(_model_dir(STUDIO_REPO))

    @modal.method()
    def transcribe(self, wav: bytes, language: str):
        """Yields {"progress": seconds} events, then {"segments": [...], "language": code}."""
        from framity_worker import studio

        yield from studio.transcribe(self.pipeline, _decode_wav(wav), language)


@app.cls(image=nova_image, gpu=NOVA_GPU, **GPU_OPTIONS)
class Nova:
    @modal.enter()
    def load(self):
        from framity_worker import nova

        self.model = nova.load_model(_model_dir(NOVA_REPO), _model_dir(NOVA_ALIGNER_REPO))

    @modal.method()
    def transcribe(self, wav: bytes, language: str):
        """Yields {"progress": seconds} events, then {"segments": [...], "language": code}."""
        from framity_worker import nova

        yield from nova.transcribe(self.model, _decode_wav(wav), language)
