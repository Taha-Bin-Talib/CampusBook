#!/usr/bin/env bash
# Owner: M3 (task 3.2). Run all three parts on your own computer (Linux or WSL):
#   bookingd (core) + API on http://localhost:4000 + frontend on http://localhost:3000
# First time: create backend/.env and frontend/.env.local from their .env.example files.
# Press Ctrl+C once to stop everything.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ ! -f "$ROOT/backend/.env" ]]; then
  echo "Missing backend/.env. Run: cp backend/.env.example backend/.env  (then set DATABASE_URL and JWT_SECRET)"
  exit 1
fi

echo "== building the core"
make -C "$ROOT/core" bookingd

echo "== installing packages (skipped when already installed)"
[[ -d "$ROOT/backend/node_modules" ]] || npm --prefix "$ROOT/backend" install
[[ -d "$ROOT/frontend/node_modules" ]] || npm --prefix "$ROOT/frontend" install
(cd "$ROOT/backend" && npx prisma generate >/dev/null)

FRONT_PID=""
cleanup() {
  [[ -n "$FRONT_PID" ]] && kill "$FRONT_PID" 2>/dev/null || true
  [[ -n "${BACK_PID:-}" ]] && kill "$BACK_PID" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "== starting core + API (deploy/start.sh, the same script Render runs)"
# Use the local migration command instead of 'migrate deploy' while developing.
(cd "$ROOT/backend" && npx prisma migrate dev --skip-seed)
SKIP_MIGRATE=1 bash "$ROOT/deploy/start.sh" &
BACK_PID=$!

echo "== starting the frontend on http://localhost:3000"
npm --prefix "$ROOT/frontend" run dev &
FRONT_PID=$!

wait -n "$BACK_PID" "$FRONT_PID"
