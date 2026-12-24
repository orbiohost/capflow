#!/usr/bin/env bash
# ==============================================================================
# Framity one-command deploy / update. Safe to re-run any time (e.g. after git pull).
#
#   ./deploy/deploy.sh      (from server/)
#
# 1. Creates .env from .env.example on first run (with random secrets) and checks it
# 2. Builds the client, server and worker images
# 3. Pushes the database schema and seeds the built-in presets (idempotent)
# 4. Starts / restarts everything and waits until the site is healthy
# ==============================================================================
set -euo pipefail
# work from server/, where docker-compose.yml and .env live
cd "$(dirname "$0")/.."

step() { printf '\n\033[1;36m=== %s ===\033[0m\n' "$*"; }
die()  { printf '\n\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }

command -v docker >/dev/null || die "Docker is not installed (see deploy/README.md, step 2)."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required ('docker compose')."

# --- 1. Configuration ---------------------------------------------------------
if [ ! -f .env ]; then
  step "Creating .env from .env.example"
  cp .env.example .env
  if command -v openssl >/dev/null; then
    sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=\"$(openssl rand -base64 32)\"|" .env
    echo "Generated a random SESSION_SECRET."
  fi
  die "Edit .env (at least DATABASE_URL and APP_URL), then run ./deploy/deploy.sh again."
fi

env_value() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

[ -n "$(env_value DATABASE_URL)" ] && ! env_value DATABASE_URL | grep -q '<' \
  || die "Set DATABASE_URL in .env to your MongoDB connection string."
[ "$(env_value SESSION_SECRET | tr -d '\n' | wc -c)" -ge 32 ] \
  || die "Set SESSION_SECRET in .env to 32+ characters (generate one with: openssl rand -base64 32)."

# --- 2. Build ------------------------------------------------------------------
# Build info for Settings -> About. The CI deploy passes BUILD_SHA; a git checkout works it out;
# a copied folder can carry it in a BUILD_SHA file next to docker-compose.yml.
if [ -z "${BUILD_SHA:-}" ]; then
  BUILD_SHA="$(git rev-parse --short HEAD 2>/dev/null || cat BUILD_SHA 2>/dev/null || echo manual)"
fi
export BUILD_SHA
export BUILD_DATE="${BUILD_DATE:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"

step "Building images (build $BUILD_SHA)"
docker compose build

# --- 3. Storage permissions + database ----------------------------------------
# Containers run as uid 1001. Volumes created by older (root) versions need their owner fixed once.
step "Preparing volumes"
docker compose run --rm --no-deps --user root --entrypoint chown worker -R 1001:1001 /models

step "Updating database schema and seed data"
docker compose --profile setup run --rm setup

# --- 4. Start --------------------------------------------------------------------
step "Starting services"
docker compose up -d --remove-orphans

step "Waiting for the API server and the site to become healthy"
health() { docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q "$1")" 2>/dev/null || true; }
for _ in $(seq 1 60); do
  if [ "$(health api)" = healthy ] && [ "$(health client)" = healthy ]; then
    docker compose ps
    printf '\n\033[1;32mFramity is up: %s\033[0m\n' "$(env_value APP_URL)"
    echo "Transcription runs on Modal: deploy it once with 'cd server/worker && modal deploy modal_app.py' and set MODAL_TOKEN_ID/MODAL_TOKEN_SECRET in .env"
    exit 0
  fi
  sleep 5
done

docker compose ps
die "The API server (now: $(health api)) or the site (now: $(health client)) did not become healthy in 5 minutes. Check: docker compose logs api client"
