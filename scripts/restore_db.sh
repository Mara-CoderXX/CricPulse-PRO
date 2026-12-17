#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.db>"
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_FILE="$1"
DB_FILE="$ROOT_DIR/backend/auction.db"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Backup file not found: $BACKUP_FILE"
  exit 1
fi

if [ -f "$DB_FILE" ]; then
  cp "$DB_FILE" "${DB_FILE}.pre_restore_$(date +%Y%m%d_%H%M%S)"
fi

sqlite3 "$DB_FILE" ".restore '$BACKUP_FILE'"
echo "Restored database from: $BACKUP_FILE"
