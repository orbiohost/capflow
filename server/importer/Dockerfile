# Framity importer: fetches videos from links (Tools → Video downloader) with yt-dlp and FFmpeg.
# A separate service from the worker, so a long 4K download never holds up anyone's captions.
# Build context is server/:
#   docker build -f importer/Dockerfile -t framity-importer .
# Rebuild weekly with the newest yt-dlp (sites change often):
#   docker compose build --pull --no-cache importer && docker compose up -d importer

FROM python:3.12-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    # framity_worker (S3 + database helpers) comes from the worker folder
    PYTHONPATH=/app/worker:/app/importer

# a home folder: Deno and yt-dlp keep YouTube's challenge solver in its cache. A system user has
# none, and without a writable cache YouTube offers few qualities or refuses the link.
RUN groupadd --system --gid 1001 framity \
    && useradd --system --uid 1001 --gid framity --create-home --home-dir /home/framity framity
ENV HOME=/home/framity \
    XDG_CACHE_HOME=/home/framity/.cache \
    DENO_DIR=/home/framity/.cache/deno

WORKDIR /app
COPY importer/requirements.txt ./importer/
# includes Deno: YouTube needs a JavaScript runtime as well as yt-dlp (https://github.com/yt-dlp/yt-dlp/issues/15012)
RUN pip install --upgrade -r importer/requirements.txt && deno --version

COPY worker/framity_worker ./worker/framity_worker
COPY importer ./importer
# .work is scratch space: each download gets a folder, deleted when it ends
RUN mkdir -p .work && chown -R framity:framity .work

USER framity
CMD ["python", "importer/importer.py"]
