#!/usr/bin/env bash
# Start the local TCU OBS dashboard stack, then open OBS.
#
# Daily use:
#   ./scripts/start-live.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_LOG="/tmp/tcu-backend.log"
FRONTEND_LOG="/tmp/tcu-frontend.log"

cd "$REPO_ROOT"

is_up() {
  local url="$1"
  curl -fsS "$url" >/dev/null 2>&1
}

start_backend() {
  if is_up "http://127.0.0.1:4000/api/health"; then
    echo "backend already running: http://127.0.0.1:4000"
    return
  fi

  echo "starting backend -> $BACKEND_LOG"
  (cd "$REPO_ROOT/backend" && nohup npm run dev >"$BACKEND_LOG" 2>&1 &)
}

start_frontend() {
  if is_up "http://127.0.0.1:5173"; then
    echo "frontend already running: http://127.0.0.1:5173"
    return
  fi

  echo "starting frontend -> $FRONTEND_LOG"
  (cd "$REPO_ROOT/frontend" && nohup npm run dev -- --host 127.0.0.1 >"$FRONTEND_LOG" 2>&1 &)
}

open_obs() {
  if [[ "$OSTYPE" == "darwin"* ]]; then
    if [[ -d "/Applications/OBS.app" ]]; then
      echo "opening OBS"
      open -a OBS
    else
      echo "OBS.app not found in /Applications. Open OBS manually."
    fi
  else
    echo "Open OBS manually, then use the overlay URL below."
  fi
}

start_backend
start_frontend

echo "waiting for services..."
for _ in {1..20}; do
  if is_up "http://127.0.0.1:4000/api/health" && is_up "http://127.0.0.1:5173"; then
    break
  fi
  sleep 0.5
done

open_obs

cat <<INFO

Ready.
Dashboard : http://127.0.0.1:5173
Overlay   : http://127.0.0.1:5173/overlay/leaderboard
Status    : http://127.0.0.1:5173/overlay/status

Logs:
Backend   : $BACKEND_LOG
Frontend  : $FRONTEND_LOG
INFO
