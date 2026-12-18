#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$ROOT_DIR/.." && pwd)"

echo "=== Satuu Bidder Pro Independent Seller & License Server ==="
echo "Building Seller Frontend..."
npm --prefix "$ROOT_DIR/frontend" run build

echo "Starting Seller Server on http://127.0.0.1:8100 (Storefront: / | Vendor Console: /vendor)..."
cd "$ROOT_DIR/backend"
exec "$REPO_ROOT/backend/.venv/bin/uvicorn" app.main:app --host 0.0.0.0 --port 8100
