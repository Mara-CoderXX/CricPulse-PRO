#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_FILE="$ROOT_DIR/backend/auction.db"
BACKUP_DIR="$ROOT_DIR/backend/backups"
mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d_%H%M%S)"
TARGET="$BACKUP_DIR/manual_backup_${STAMP}.db"

if [ ! -f "$DB_FILE" ]; then
  echo "Database file not found at $DB_FILE"
  exit 1
fi

sqlite3 "$DB_FILE" ".backup '$TARGET'"
echo "Created consistent SQLite backup at: $TARGET"
