#!/usr/bin/env bash
# ==============================================================================
# Runs ON THE SERVER, called by the GitHub Actions deploy (.github/workflows/ci-cd.yml).
#
#   remote-deploy.sh <staging dir> <live dir> <build sha> [app url]
#
# The workflow has already uploaded the new code to <staging dir>. This script:
#   1. backs up the live folder to <live>-prev-ci-<timestamp> (keeps the newest $KEEP_BACKUPS of
#      these; backups you made by hand, <live>-prev-<timestamp>, are never touched)
#   2. copies the new code over the live folder, keeping what only lives on the server
#      (server/.env, storage, certificates, node_modules)
#      With [app url], a changed address is written to server/.env and the old one is kept in
#      OLD_APP_URLS, so it goes on working. The new address must already reach this server.
#   3. runs deploy/deploy.sh (build images, update DB schema, restart, wait for healthy)
#   4. if that fails, puts the backup back and redeploys it, so the site stays up
# ==============================================================================
set -euo pipefail

STAGING="${1:?staging dir}"
LIVE="${2:?live dir}"
BUILD_SHA="${3:-manual}"
NEW_URL="${4:-}"
NEW_URL="${NEW_URL%/}"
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

ENV_FILE="$LIVE/server/.env"
env_value() { { grep -E "^$1=" "$ENV_FILE" || true; } | tail -1 | cut -d= -f2- | tr -d "\r\"'"; }
set_env() { # name value
  if grep -qE "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=\"$2\"|" "$ENV_FILE"
  else printf '\n%s="%s"\n' "$1" "$2" >> "$ENV_FILE"; fi
}

OLD_URL="$(env_value APP_URL)"
OLD_URL="${OLD_URL%/}"
if [ -z "$NEW_URL" ] || [ "$NEW_URL" = "$OLD_URL" ]; then
  NEW_URL=""
else
  [[ "$NEW_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || { echo "APP_URL must look like https://example.com, not '$NEW_URL'" >&2; exit 1; }
  # stop before touching anything if the domain, its certificate or its proxy isn't set up yet
  curl -fsS -m 20 -o /dev/null "$NEW_URL/api/health" \
    || { echo "$NEW_URL does not reach this site yet: set up its DNS, certificate and proxy first." >&2; exit 1; }
fi

step "Backing up $LIVE to $BACKUP"
cp -a "$LIVE" "$BACKUP"
# prune only the pipeline's own backups, newest first
ls -1dt "${LIVE}"-prev-ci-* 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))" | xargs -r rm -rf

step "Installing build $BUILD_SHA"
rsync -a --delete "${PROTECT[@]}" "$STAGING"/ "$LIVE"/
echo "$BUILD_SHA" > "$LIVE/server/BUILD_SHA"
chmod +x "$LIVE"/server/deploy/*.sh

if [ -n "$NEW_URL" ]; then
  step "Changing the address from $OLD_URL to $NEW_URL"
  # earlier addresses, without the new one (in case of a move back)
  OLDER="$(printf '%s,%s' "$OLD_URL" "$(env_value OLD_APP_URLS)" | tr ',' '\n' | { grep -vxF -e "$NEW_URL" -e '' || true; } | sort -u | paste -sd, -)"
  set_env OLD_APP_URLS "$OLDER"
  set_env APP_URL "$NEW_URL"
fi

export BUILD_SHA BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

step "Running deploy.sh (log: $LOG)"
if (cd "$LIVE/server" && ./deploy/deploy.sh) 2>&1 | tee "$LOG"; then
  rm -rf "$STAGING"
  printf '\n\033[1;32mDeployed build %s\033[0m\n' "$BUILD_SHA"
  exit 0
fi

step "Deploy FAILED: rolling back to $BACKUP"
rsync -a --delete "${PROTECT[@]}" "$BACKUP"/ "$LIVE"/
[ -z "$NEW_URL" ] || cp -a "$BACKUP/server/.env" "$ENV_FILE"
export BUILD_SHA="$(cat "$LIVE/server/BUILD_SHA" 2>/dev/null || echo rollback)"
(cd "$LIVE/server" && ./deploy/deploy.sh) 2>&1 | tee -a "$LOG" || echo "Rollback deploy also failed, check $LOG" >&2
exit 1
