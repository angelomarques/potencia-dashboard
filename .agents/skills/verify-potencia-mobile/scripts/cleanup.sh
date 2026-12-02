#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${VERIFY_MOBILE_PORT:-19006}"
RUN_DIR="$SKILL_DIR/.run-$PORT"

if [[ -f "$RUN_DIR/state.env" ]]; then
  # shellcheck disable=SC1091
  source "$RUN_DIR/state.env" || true
  if [[ -n "${VERIFY_MOBILE_PID:-}" ]]; then
    kill -- -"$VERIFY_MOBILE_PID" 2>/dev/null || kill "$VERIFY_MOBILE_PID" 2>/dev/null || true
    for _ in $(seq 1 10); do
      if ! kill -0 "$VERIFY_MOBILE_PID" 2>/dev/null; then
        break
      fi
      sleep 0.5
    done
    if kill -0 "$VERIFY_MOBILE_PID" 2>/dev/null; then
      kill -9 -- -"$VERIFY_MOBILE_PID" 2>/dev/null || kill -9 "$VERIFY_MOBILE_PID" 2>/dev/null || true
    fi
  fi
fi

rm -rf "$RUN_DIR"
echo "CLEANED port=$PORT (proof artifacts in .verify-artifacts/ preserved)"
