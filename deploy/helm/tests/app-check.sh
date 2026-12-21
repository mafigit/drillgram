#!/usr/bin/env bash
# For a step of a chart test, run by signed-in.sh with $APP (the app's address) and $COOKIE (the
# admin's session): what the app gives out besides its pages, and what needs more of the way in
# than a request and its answer. A WebSocket goes through the Service as through an Ingress.
set -euo pipefail

# answer <curl arguments>: the status of the answer.
answer() { curl -sS -o /dev/null -w '%{http_code}' "$@"; }
expect() {
  if [ "$2" != "$3" ]; then
    echo "$1: $2, want $3" >&2
    exit 1
  fi
}

# The service worker is asked for anew every time: it says which build is the current one. What
# it answered is said when it fails: a failure seen once on CI (2026-12-21) left nothing to read.
sw=$(curl -fsS -D - -o /dev/null "$APP/sw.js" | tr -d '\r') || sw="(curl failed: $sw)"
printf '%s\n' "$sw" | grep -qi '^cache-control: no-cache$' ||
  { printf '/sw.js is kept by the browser; it answered:\n%s\n' "$sw" >&2; exit 1; }
expect /manifest.webmanifest "$(answer "$APP/manifest.webmanifest")" 200
expect /THIRD-PARTY-NOTICES.txt "$(answer "$APP/THIRD-PARTY-NOTICES.txt")" 200
expect /tech-icons/NOTICE.txt "$(answer "$APP/tech-icons/NOTICE.txt")" 200
# A file of an earlier build that is not there is not found: never the app's page in its place.
expect /assets/x.js "$(answer "$APP/assets/x.js")" 404

# An agent without the token of a tab that shares is refused.
expect "/mcp without a token" "$(answer -X POST -H 'Accept: application/json, text/event-stream' \
  -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"ping"}' "$APP/mcp")" 401

# upgrade <path> [header…]: the status of a WebSocket handshake. The connection stays open
# after a 101, so curl is stopped after a moment; what it printed is the status.
upgrade() {
  local path=$1
  shift
  curl -sS -o /dev/null -w '%{http_code}' --http1.1 --max-time 3 -b "$COOKIE" -H "Origin: $APP" \
    -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
    -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' "$@" "$APP$path" 2>/dev/null || true
}
# The tab that shares with an agent (J7), with its secret.
secret=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
expect "the agent's socket" "$(upgrade /api/agent/socket -H "Sec-WebSocket-Protocol: drillgram-agent, $secret")" 101
# A room of a shared session (J19).
expect "a room" "$(upgrade /signal/abcdefghijklmnopqrstuv)" 101
