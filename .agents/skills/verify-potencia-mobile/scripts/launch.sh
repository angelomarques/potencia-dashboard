#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$SKILL_DIR/../../.." && pwd)"
PORT="${VERIFY_MOBILE_PORT:-19006}"
RUN_DIR="$SKILL_DIR/.run-$PORT"
mkdir -p "$RUN_DIR"

if [[ -f "$RUN_DIR/state.env" ]]; then
  # shellcheck disable=SC1091
  source "$RUN_DIR/state.env" || true
  if [[ -n "${VERIFY_MOBILE_PID:-}" ]] && kill -0 "$VERIFY_MOBILE_PID" 2>/dev/null; then
    echo "Already running pid=$VERIFY_MOBILE_PID url=$VERIFY_MOBILE_URL"
    exit 0
  fi
  rm -f "$RUN_DIR/state.env"
fi

if curl --noproxy '127.0.0.1,localhost' -sf -o /dev/null "http://127.0.0.1:$PORT/"; then
  echo "FAIL: port $PORT is already serving a process not started by this verification run. Set VERIFY_MOBILE_PORT to an unused port."
  exit 1
fi

cd "$ROOT"

if [[ -f "$ROOT/apps/mobile/.env.local" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/apps/mobile/.env.local"
  set +a
fi

API_URL="${EXPO_PUBLIC_API_URL:-http://127.0.0.1:43210}"

setsid env CI=1 EXPO_PUBLIC_API_URL="$API_URL" \
  pnpm --filter @potencia/android exec expo start --web --port "$PORT" \
  >"$RUN_DIR/expo.log" 2>&1 < /dev/null &
PID=$!

cat >"$RUN_DIR/state.env" <<EOF
VERIFY_MOBILE_PID=$PID
VERIFY_MOBILE_PORT=$PORT
VERIFY_MOBILE_URL=http://127.0.0.1:$PORT
EXPO_PUBLIC_API_URL=$API_URL
EOF

for _ in $(seq 1 90); do
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "FAIL: expo start --web exited early. Last log lines:"
    tail -n 40 "$RUN_DIR/expo.log" || true
    rm -f "$RUN_DIR/state.env"
    exit 1
  fi
  body="$(curl --noproxy '127.0.0.1,localhost' -sS --max-time 15 "http://127.0.0.1:$PORT/" 2>/dev/null || true)"
  if [[ "$body" == *'id="root"'* || "$body" == *"<html"* ]]; then
    echo "READY pid=$PID url=http://127.0.0.1:$PORT api=$API_URL"
    exit 0
  fi
  sleep 1
done

echo "FAIL: launch timeout on port $PORT. Last log lines:"
tail -n 40 "$RUN_DIR/expo.log" || true
kill -- -"$PID" 2>/dev/null || kill "$PID" 2>/dev/null || true
rm -f "$RUN_DIR/state.env"
exit 1
