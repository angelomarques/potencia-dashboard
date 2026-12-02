#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${VERIFY_PORT:-43210}"
RUN_DIR="$SKILL_DIR/.run-$PORT"

if [[ ! -f "$RUN_DIR/state.env" ]]; then
  echo "FAIL doctor: no state.env at $RUN_DIR. Run launch.sh first."
  exit 1
fi

# shellcheck disable=SC1091
source "$RUN_DIR/state.env"

if [[ -z "${VERIFY_LAUNCH_PID:-}" ]] || ! kill -0 "$VERIFY_LAUNCH_PID" 2>/dev/null; then
  echo "FAIL doctor: recorded pid=${VERIFY_LAUNCH_PID:-none} is not running."
  exit 1
fi

URL="${VERIFY_URL:-http://127.0.0.1:$PORT}"

sign_in_code="$(curl --noproxy '127.0.0.1,localhost' -s -o /dev/null -w '%{http_code}' "$URL/sign-in" || true)"
projects_code="$(curl --noproxy '127.0.0.1,localhost' -s -o /dev/null -w '%{http_code}' "$URL/projects" || true)"
api_code="$(curl --noproxy '127.0.0.1,localhost' -s -o /dev/null -w '%{http_code}' "$URL/api/projects" || true)"

echo "doctor: pid=$VERIFY_LAUNCH_PID url=$URL"
echo "  GET /sign-in      -> HTTP $sign_in_code (expect 200)"
echo "  GET /projects     -> HTTP $projects_code (expect 302 or 307)"
echo "  GET /api/projects -> HTTP $api_code (expect 401)"

if [[ "$sign_in_code" != "200" ]]; then
  echo "FAIL doctor: /sign-in did not return 200"
  exit 1
fi
if [[ "$projects_code" != "307" && "$projects_code" != "302" ]]; then
  echo "FAIL doctor: unauthenticated /projects did not redirect"
  exit 1
fi
if [[ "$api_code" != "401" ]]; then
  echo "FAIL doctor: unauthenticated /api/projects did not return 401"
  exit 1
fi

echo "PASS doctor"
