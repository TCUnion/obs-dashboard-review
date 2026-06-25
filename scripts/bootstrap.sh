#!/usr/bin/env bash
# TCU OBS Live — one-shot bootstrap / upgrade.
#
# Use cases:
#   - Fresh machine: clones-and-runs in <5 min
#   - Existing install: `npm install` + merge new env keys + restart servers
#
# Steps (all idempotent):
#   1. `git pull` (optional, prompts)
#   2. npm install — backend + frontend (updates deps too)
#   3. pip install / upgrade Python deps
#   4. Sync backend/.env with .env.bootstrap (add missing keys, keep your values)
#   5. Restart backend + frontend dev servers (optional)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# Detect mode by checking if installed
MODE="install"
[[ -d backend/node_modules ]] && [[ -f backend/.env ]] && MODE="upgrade"

echo "==> TCU OBS Live bootstrap ($MODE mode)"
echo "    Working in: $REPO_ROOT"

# ── 0. Optional git pull ──────────────────────────────────────────────────
if [[ -d .git ]]; then
  read -r -p "==> [0/5] Run \`git pull\` to fetch latest? [Y/n] " PULL
  if [[ ! "$PULL" =~ ^[Nn]$ ]]; then
    git pull --ff-only || echo "    (git pull failed — continuing)"
  fi
fi

# ── 1. Node deps ──────────────────────────────────────────────────────────
echo "==> [1/5] Installing/updating backend deps"
(cd backend && npm install)

echo "==> [2/5] Installing/updating frontend deps"
(cd frontend && npm install)

# ── 2. Python deps ────────────────────────────────────────────────────────
echo "==> [3/5] Installing/updating Python deps for OBS scripts"
python3 -m pip install --user --break-system-packages --upgrade \
  sounddevice openai-whisper numpy anthropic 2>&1 | tail -3 || {
    echo "    (Python deps install failed — non-fatal; Whisper / AI chat scripts won't work)"
}

# ── 3. Sync backend/.env with .env.bootstrap ──────────────────────────────
echo "==> [4/5] Syncing backend/.env"
ENV_FILE="$REPO_ROOT/backend/.env"
BOOTSTRAP_FILE="$REPO_ROOT/backend/.env.bootstrap"

if [[ ! -f "$ENV_FILE" ]]; then
  # Fresh install — copy whole bootstrap, prompt for password
  cp "$BOOTSTRAP_FILE" "$ENV_FILE"
  echo "    Created backend/.env from .env.bootstrap"
  if grep -q '^OBS_WS_PASSWORD=$' "$ENV_FILE"; then
    echo ""
    echo "    OBS WS password is blank. Get from OBS → Tools → WebSocket Server Settings."
    read -r -s -p "    Paste OBS_WS_PASSWORD (input hidden): " OBS_PW
    echo ""
    if [[ "$OSTYPE" == "darwin"* ]]; then
      sed -i '' "s|^OBS_WS_PASSWORD=$|OBS_WS_PASSWORD=$OBS_PW|" "$ENV_FILE"
    else
      sed -i "s|^OBS_WS_PASSWORD=$|OBS_WS_PASSWORD=$OBS_PW|" "$ENV_FILE"
    fi
    echo "    OBS_WS_PASSWORD written"
  fi
else
  # Upgrade — diff keys, append any missing ones, never overwrite existing values
  ADDED=0
  while IFS= read -r LINE; do
    # skip blank lines & comments
    [[ -z "$LINE" || "$LINE" == \#* ]] && continue
    KEY="${LINE%%=*}"
    if ! grep -q "^${KEY}=" "$ENV_FILE"; then
      echo "$LINE" >> "$ENV_FILE"
      echo "    + added missing key: $KEY"
      ADDED=$((ADDED + 1))
    fi
  done < "$BOOTSTRAP_FILE"
  if [[ $ADDED -eq 0 ]]; then
    echo "    backend/.env already has all keys — no change"
  else
    echo "    Appended $ADDED new key(s); existing values preserved"
  fi
fi

# ── 4. Restart dev servers ────────────────────────────────────────────────
echo ""
read -r -p "==> [5/5] (Re)start backend + frontend dev servers? [Y/n] " START
if [[ ! "$START" =~ ^[Nn]$ ]]; then
  echo "    Stopping any running tsx/vite processes..."
  pkill -f "tsx watch" 2>/dev/null || true
  pkill -f "vite" 2>/dev/null || true
  sleep 1
  echo "    Starting backend → /tmp/tcu-backend.log"
  (cd backend && nohup npm run dev > /tmp/tcu-backend.log 2>&1 &)
  echo "    Starting frontend → /tmp/tcu-frontend.log"
  (cd frontend && nohup npm run dev > /tmp/tcu-frontend.log 2>&1 &)
  sleep 2
  echo ""
  echo "    backend  : http://localhost:4000/api/health"
  echo "    frontend : http://localhost:5174"
  echo "    overlay  : http://localhost:5174/overlay/leaderboard"
fi

echo ""
echo "==> Bootstrap complete ($MODE)."
if [[ "$MODE" == "install" ]]; then
  echo ""
  echo "Next steps (manual, one-time per machine):"
  echo "  1. OBS → File → Scene Collection → Import → obs-config/TCU-Live.json"
  echo "  2. Tools → WebSocket Server Settings → Enable (password = backend/.env OBS_WS_PASSWORD)"
  echo "  3. node backend/scripts/fix-race-fonts.mjs   (patch CJK fonts)"
  echo "  4. See HANDOVER.md for live-day operations"
fi
