#!/usr/bin/env bash
# Owner: M3 (task 3.2). Start command for the Render web service.
#   1. start the C++ core (bookingd) in the background
#   2. wait up to 10 s for its Unix socket to appear
#   3. apply database migrations
#   4. start the Node API
# If either process stops, the other is stopped too and the script exits with an
# error, so Render notices and restarts the whole service. Without this, the API
# would keep running against a dead core and every booking would fail with 503.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export CORE_SOCKET="${CORE_SOCKET:-/tmp/campusbook.sock}"
WORKERS="${CORE_WORKERS:-4}"
BOOKINGD="$ROOT/core/bookingd"

log() { echo "[start] $*"; }

if [[ ! -x "$BOOKINGD" ]]; then
  log "core/bookingd is missing. Check that the build command ran 'make -C core'."
  exit 1
fi

# A socket file left over from an earlier run would stop bind() from working.
rm -f "$CORE_SOCKET"

log "starting bookingd (socket $CORE_SOCKET, $WORKERS workers)"
"$BOOKINGD" --socket "$CORE_SOCKET" --workers "$WORKERS" &
CORE_PID=$!
API_PID=""

stop_all() {
  # Forward Render's SIGTERM so bookingd and the API both shut down cleanly.
  [[ -n "$API_PID" ]] && kill -TERM "$API_PID" 2>/dev/null || true
  kill -TERM "$CORE_PID" 2>/dev/null || true
}
trap 'stop_all; wait; exit 0' TERM INT

for _ in $(seq 1 40); do                     # 40 x 0.25 s = 10 s
  [[ -S "$CORE_SOCKET" ]] && break
  if ! kill -0 "$CORE_PID" 2>/dev/null; then
    log "bookingd exited during start-up"
    exit 1
  fi
  sleep 0.25
done
if [[ ! -S "$CORE_SOCKET" ]]; then
  log "bookingd did not create $CORE_SOCKET within 10 seconds"
  stop_all
  exit 1
fi
log "bookingd is ready"

cd "$ROOT/backend"
if [[ "${SKIP_MIGRATE:-0}" != "1" ]]; then
  log "applying database migrations"
  npx prisma migrate deploy
fi

log "starting the API on port ${PORT:-4000}"
node src/server.js &
API_PID=$!

# Wait until EITHER process exits, then stop the other one.
set +e
wait -n "$CORE_PID" "$API_PID"
STATUS=$?
set -e
if kill -0 "$CORE_PID" 2>/dev/null; then
  log "the API stopped (exit $STATUS); stopping bookingd"
else
  log "bookingd stopped (exit $STATUS); stopping the API"
fi
stop_all
wait 2>/dev/null || true
exit "$(( STATUS == 0 ? 1 : STATUS ))"   # always non-zero: Render should restart us
