# CapFlow worker (job queue, caption translation, FFmpeg/libass rendering). Speech-to-text runs on
# Modal GPUs (worker/modal_app.py); set MODAL_TOKEN_ID / MODAL_TOKEN_SECRET in .env.
# Build context is server/:
#   docker build -f worker/Dockerfile -t capflow-worker .

FROM python:3.12-slim-bookworm

# ffmpeg (Debian builds include libass + harfbuzz), Noto fonts as fallbacks for Devanagari/CJK glyphs
RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg fonts-noto-core fonts-noto-cjk ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    # the translation model is downloaded here on first use; mount a volume to keep it
    HF_HOME=/models

RUN groupadd --system --gid 1001 capflow && useradd --system --uid 1001 --gid capflow capflow

WORKDIR /app
COPY worker/requirements.txt ./worker/
RUN pip install -r worker/requirements.txt

COPY assets ./assets
COPY worker ./worker
# .work is per-job scratch space (files come from S3, get processed, and go back to S3)
RUN mkdir -p .work /models && chown -R capflow:capflow .work /models

USER capflow
CMD ["python", "worker/worker.py"]
