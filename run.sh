#!/usr/bin/env bash
# Runs Blindfold Trainer: local server + opens the browser.
#
#   ./run.sh              starts the server and opens Chromium on the app
#   ./run.sh --no-open    starts the server without opening a browser
#   ./run.sh test         runs the tests (no server)
#   PORT=9000 ./run.sh    changes the port (8000 by default)
#
# Ctrl+C stops the server. The server only listens on your own machine (127.0.0.1).
# The cube's Bluetooth needs Chrome, Chromium or Edge (Firefox does not support it).

set -u
cd "$(dirname "$0")" || exit 1

PORT="${PORT:-8000}"
URL="http://localhost:${PORT}/web/"
OPEN=1

case "${1:-}" in
  -h|--help)
    sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  test)
    if ! command -v node >/dev/null 2>&1; then
      echo "Node.js not found: Node 20 or newer is needed to run the tests." >&2
      exit 1
    fi
    exec node --test "test/*.test.js"
    ;;
  --no-open) OPEN=0 ;;
  "") ;;
  *)
    echo "Unknown option: $1 (see ./run.sh --help)" >&2
    exit 1
    ;;
esac

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 not found: it is used to serve the app's files." >&2
  exit 1
fi

# Is the port already taken? (probably the app already running in another terminal)
port_busy() {
  python3 - "$PORT" <<'PY'
import socket, sys
s = socket.socket()
try:
    s.bind(("127.0.0.1", int(sys.argv[1])))
except OSError:
    sys.exit(0)   # busy
sys.exit(1)       # free
PY
}

# Browser: a Chromium first (Web Bluetooth), otherwise the default browser.
open_browser() {
  local b
  for b in chromium chromium-browser google-chrome google-chrome-stable microsoft-edge; do
    if command -v "$b" >/dev/null 2>&1; then
      "$b" "$URL" >/dev/null 2>&1 &
      return 0
    fi
  done
  if command -v xdg-open >/dev/null 2>&1; then
    echo "No Chromium found: opening in the default browser."
    echo "⚠ The cube's Bluetooth connection will not work in Firefox: open ${URL} in Chromium, Chrome or Edge."
    xdg-open "$URL" >/dev/null 2>&1 &
    return 0
  fi
  echo "No browser found: open ${URL} yourself."
  return 1
}

if port_busy; then
  echo "Port ${PORT} is already in use (the app may already be running)."
  echo "→ ${URL}"
  [ "$OPEN" = 1 ] && open_browser
  exit 0
fi

echo "Blindfold Trainer → ${URL}"
echo "Press Ctrl+C to stop."

python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null; echo; echo "Server stopped."; exit 0' INT TERM
trap 'kill "$SERVER_PID" 2>/dev/null' EXIT

# wait for the server to respond before opening the page
for _ in $(seq 1 50); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "The server did not start (port ${PORT} unavailable?)." >&2
    exit 1
  fi
  python3 - "$PORT" <<'PY' && break
import socket, sys
try:
    socket.create_connection(("127.0.0.1", int(sys.argv[1])), timeout=0.2).close()
except OSError:
    sys.exit(1)
PY
  sleep 0.1
done

[ "$OPEN" = 1 ] && open_browser

wait "$SERVER_PID"
