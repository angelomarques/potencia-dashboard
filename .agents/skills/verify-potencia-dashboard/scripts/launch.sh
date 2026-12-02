#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$SKILL_DIR/../../.." && pwd)"
PORT="${VERIFY_PORT:-43210}"
RUN_DIR="$SKILL_DIR/.run-$PORT"
mkdir -p "$RUN_DIR"

if [[ -f "$RUN_DIR/state.env" ]]; then
  # shellcheck disable=SC1091
  source "$RUN_DIR/state.env" || true
  if [[ -n "${VERIFY_LAUNCH_PID:-}" ]] && kill -0 "$VERIFY_LAUNCH_PID" 2>/dev/null; then
    echo "Already running pid=$VERIFY_LAUNCH_PID url=$VERIFY_URL"
    exit 0
  fi
  rm -f "$RUN_DIR/state.env"
fi

if curl --noproxy '127.0.0.1,localhost' -sf -o /dev/null "http://127.0.0.1:$PORT/sign-in"; then
  echo "FAIL: port $PORT is already serving a process not started by this verification run. Set VERIFY_PORT to an unused port."
  exit 1
fi

cd "$ROOT"

if [[ -n "${VERIFY_ENV_FILE:-}" && -f "${VERIFY_ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$VERIFY_ENV_FILE"
  set +a
elif [[ -f "$ROOT/.env.local" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env.local"
  set +a
fi

setsid pnpm exec next dev --hostname 127.0.0.1 --port "$PORT" >"$RUN_DIR/next.log" 2>&1 < /dev/null &
PID=$!

cat >"$RUN_DIR/state.env" <<EOF
VERIFY_LAUNCH_PID=$PID
VERIFY_PORT=$PORT
VERIFY_URL=http://127.0.0.1:$PORT
EOF

for _ in $(seq 1 90); do
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "FAIL: next dev exited early. Last log lines:"
    tail -n 30 "$RUN_DIR/next.log" || true
    rm -f "$RUN_DIR/state.env"
    exit 1
  fi
  body="$(curl --noproxy '127.0.0.1,localhost' -sS --max-time 30 "http://127.0.0.1:$PORT/sign-in" 2>/dev/null || true)"
  if [[ "$body" == *"Sign In"* ]]; then
    echo "READY pid=$PID url=http://127.0.0.1:$PORT"
    exit 0
  fi
  sleep 1
done

echo "FAIL: launch timeout on port $PORT. Last log lines:"
tail -n 30 "$RUN_DIR/next.log" || true
kill -- -"$PID" 2>/dev/null || kill "$PID" 2>/dev/null || true
rm -f "$RUN_DIR/state.env"
exit 1
