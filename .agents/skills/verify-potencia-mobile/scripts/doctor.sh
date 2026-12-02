#!/usr/bin/env bash
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${VERIFY_MOBILE_PORT:-19006}"
RUN_DIR="$SKILL_DIR/.run-$PORT"

if [[ ! -f "$RUN_DIR/state.env" ]]; then
  echo "FAIL doctor: no state.env at $RUN_DIR. Run launch.sh first."
  exit 1
fi

# shellcheck disable=SC1091
source "$RUN_DIR/state.env"

if [[ -z "${VERIFY_MOBILE_PID:-}" ]] || ! kill -0 "$VERIFY_MOBILE_PID" 2>/dev/null; then
  echo "FAIL doctor: recorded pid=${VERIFY_MOBILE_PID:-none} is not running."
  exit 1
fi

URL="${VERIFY_MOBILE_URL:-http://127.0.0.1:$PORT}"
API_URL="${EXPO_PUBLIC_API_URL:-http://127.0.0.1:43210}"

web_code="$(curl --noproxy '127.0.0.1,localhost' -s -o /dev/null -w '%{http_code}' "$URL/" || true)"
api_code="$(curl --noproxy '127.0.0.1,localhost' -s --max-time 2 -o /dev/null -w '%{http_code}' "$API_URL/sign-in" || true)"

echo "doctor: pid=$VERIFY_MOBILE_PID url=$URL api=$API_URL"
echo "  GET $URL/              -> HTTP $web_code (expect 200)"
echo "  GET $API_URL/sign-in   -> HTTP $api_code"

if [[ "$web_code" != "200" ]]; then
  echo "FAIL doctor: Expo web root did not return 200"
  exit 1
fi

if [[ "${REQUIRE_API:-0}" == "1" && "$api_code" != "200" ]]; then
  echo "FAIL doctor: REQUIRE_API=1 but API at $API_URL did not return 200"
  exit 1
fi

echo "PASS doctor"
