#!/usr/bin/env bash
# Trigger Telegram notifications via the dev-server /api/notify/check endpoint.
#
# Designed to be run every minute (cron or launchd). It:
#   1. starts the Vite dev server if it is not already running,
#   2. curls /api/notify/check,
#   3. prints the JSON summary.
set -uo pipefail

cd "$(dirname "$0")/.."

HOST="http://localhost:${PORT:-5173}"
LOG="/tmp/schedule-dev.log"
STARTED=0

# Start the dev server if it isn't already answering.
if ! curl -sf -m 2 "$HOST/api/timetable" > /dev/null 2>&1; then
  nohup npm run dev -- --port "${PORT:-5173}" > "$LOG" 2>&1 &
  STARTED=1
  # wait up to 60s for the /api proxy to come up
  for _ in $(seq 1 60); do
    if curl -sf -m 2 "$HOST/api/timetable" > /dev/null 2>&1; then
      break
    fi
    sleep 1
  done
fi

if ! curl -sf -m 10 "$HOST/api/timetable" > /dev/null 2>&1; then
  echo "{\"error\": \"dev server not reachable at $HOST (log: $LOG)\"}"
  exit 1
fi

curl -s -m 15 "$HOST/api/notify/check"
echo ""
