#!/usr/bin/env bash
# ==============================================================================
# Runs ON THE SERVER, called by the GitHub Actions deploy (.github/workflows/ci-cd.yml).
#
#   remote-deploy.sh <staging dir> <live dir> <build sha>
#
# The workflow has already uploaded the new code to <staging dir>. This script:
#   1. backs up the live folder to <live>-prev-ci-<timestamp> (keeps the newest $KEEP_BACKUPS of
#      these; backups you made by hand, <live>-prev-<timestamp>, are never touched)
#   2. copies the new code over the live folder, keeping what only lives on the server
#      (server/.env, storage, certificates, node_modules)
#   3. runs deploy/deploy.sh (build images, update DB schema, restart, wait for healthy)
#   4. if that fails, puts the backup back and redeploys it, so the site stays up
# ==============================================================================
set -euo pipefail

STAGING="${1:?staging dir}"
LIVE="${2:?live dir}"
BUILD_SHA="${3:-manual}"
KEEP_BACKUPS="${KEEP_BACKUPS:-3}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="${LIVE}-prev-ci-${STAMP}"
LOG="${LIVE}-deploy.log"

step() { printf '\n\033[1;36m=== %s ===\033[0m\n' "$*"; }

# files that exist only on the server and must survive every deploy
PROTECT=(
  --exclude=/server/.env
  --exclude=/server/storage/
  --exclude=/server/.work/
  --exclude=/server/deploy/certbot/
  --exclude=node_modules/
  --exclude=.next/
)

command -v rsync >/dev/null || { apt-get update -qq && apt-get install -y -qq rsync; }

[ -f "$LIVE/server/.env" ] || { echo "No $LIVE/server/.env: do the first install by hand (server/deploy/README.md)." >&2; exit 1; }

step "Backing up $LIVE to $BACKUP"
cp -a "$LIVE" "$BACKUP"
# prune only the pipeline's own backups, newest first
ls -1dt "${LIVE}"-prev-ci-* 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))" | xargs -r rm -rf

step "Installing build $BUILD_SHA"
rsync -a --delete "${PROTECT[@]}" "$STAGING"/ "$LIVE"/
echo "$BUILD_SHA" > "$LIVE/server/BUILD_SHA"
chmod +x "$LIVE"/server/deploy/*.sh

export BUILD_SHA BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

step "Running deploy.sh (log: $LOG)"
if (cd "$LIVE/server" && ./deploy/deploy.sh) 2>&1 | tee "$LOG"; then
  rm -rf "$STAGING"
  printf '\n\033[1;32mDeployed build %s\033[0m\n' "$BUILD_SHA"
  exit 0
fi

step "Deploy FAILED: rolling back to $BACKUP"
rsync -a --delete "${PROTECT[@]}" "$BACKUP"/ "$LIVE"/
export BUILD_SHA="$(cat "$LIVE/server/BUILD_SHA" 2>/dev/null || echo rollback)"
(cd "$LIVE/server" && ./deploy/deploy.sh) 2>&1 | tee -a "$LOG" || echo "Rollback deploy also failed, check $LOG" >&2
exit 1
