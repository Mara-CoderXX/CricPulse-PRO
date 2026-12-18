#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "=== Satuu Bidder Pro Local LAN Launcher ==="

if [ ! -d "$ROOT_DIR/frontend/dist" ]; then
  echo "[1/3] Building frontend bundle for offline LAN serving..."
  npm --prefix "$ROOT_DIR/frontend" run build
else
  echo "[1/3] Frontend dist/ ready."
fi

echo "[2/3] Running database migrations..."
cd "$ROOT_DIR/backend"
.venv/bin/alembic upgrade head

LAN_IP=$(python3 - <<'PY'
import socket
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try:
    s.connect(("10.255.255.255", 1))
    print(s.getsockname()[0])
except Exception:
    print("127.0.0.1")
finally:
    s.close()
PY
)

echo "[3/3] Starting Satuu Bidder Pro Server..."
echo "  Local Access: http://127.0.0.1:8000"
echo "  LAN Access:   http://${LAN_IP}:8000"
echo "  Projector:    http://${LAN_IP}:8000/display/1"
echo "  OBS Live:     http://${LAN_IP}:8000/overlay/1/live"
echo ""

exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
