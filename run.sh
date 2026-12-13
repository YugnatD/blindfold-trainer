#!/usr/bin/env bash
# Lance Blindfold Trainer : serveur local + ouverture du navigateur.
#
#   ./run.sh              démarre le serveur et ouvre Chromium sur l'application
#   ./run.sh --no-open    démarre le serveur sans ouvrir de navigateur
#   ./run.sh test         lance les tests (aucun serveur)
#   PORT=9000 ./run.sh    change le port (8000 par défaut)
#
# Ctrl+C arrête le serveur. Le serveur n'écoute que sur ta machine (127.0.0.1).
# Le Bluetooth du cube exige Chrome, Chromium ou Edge (Firefox ne le gère pas).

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
      echo "Node.js est introuvable : il faut Node 20 ou plus pour lancer les tests." >&2
      exit 1
    fi
    exec node --test "test/*.test.js"
    ;;
  --no-open) OPEN=0 ;;
  "") ;;
  *)
    echo "Option inconnue : $1 (voir ./run.sh --help)" >&2
    exit 1
    ;;
esac

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 est introuvable : il sert à servir les fichiers de l'application." >&2
  exit 1
fi

# Le port est-il déjà pris ? (probablement l'application déjà lancée dans un autre terminal)
port_busy() {
  python3 - "$PORT" <<'PY'
import socket, sys
s = socket.socket()
try:
    s.bind(("127.0.0.1", int(sys.argv[1])))
except OSError:
    sys.exit(0)   # occupé
sys.exit(1)       # libre
PY
}

# Navigateur : un Chromium d'abord (Web Bluetooth), sinon le navigateur par défaut.
open_browser() {
  local b
  for b in chromium chromium-browser google-chrome google-chrome-stable microsoft-edge; do
    if command -v "$b" >/dev/null 2>&1; then
      "$b" "$URL" >/dev/null 2>&1 &
      return 0
    fi
  done
  if command -v xdg-open >/dev/null 2>&1; then
    echo "Aucun Chromium trouvé : ouverture dans le navigateur par défaut."
    echo "⚠ La connexion Bluetooth du cube ne marchera pas dans Firefox : ouvre ${URL} dans Chromium, Chrome ou Edge."
    xdg-open "$URL" >/dev/null 2>&1 &
    return 0
  fi
  echo "Aucun navigateur trouvé : ouvre ${URL} toi-même."
  return 1
}

if port_busy; then
  echo "Le port ${PORT} est déjà utilisé (l'application tourne peut-être déjà)."
  echo "→ ${URL}"
  [ "$OPEN" = 1 ] && open_browser
  exit 0
fi

echo "Blindfold Trainer → ${URL}"
echo "Ctrl+C pour arrêter."

python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null; echo; echo "Serveur arrêté."; exit 0' INT TERM
trap 'kill "$SERVER_PID" 2>/dev/null' EXIT

# on attend que le serveur réponde avant d'ouvrir la page
for _ in $(seq 1 50); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "Le serveur n'a pas démarré (port ${PORT} indisponible ?)." >&2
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
