# CricPulse Pro — Configuration Snapshot & Restore Guide

## Configuration Snapshot vs Database Backup
- **Configuration Snapshot (`/settings` -> Configuration Snapshots or `/seller`):** Captures versioned JSON state of organisation settings, branding, interface defaults, and tournament rule presets (or platform editions/add-ons/global configs in seller scope).
- **Database Backup (`/admin` -> LAN & Backups or `scripts/backup_db.sh`):** Full SQLite/PostgreSQL file dump containing operational rows (players, bids, matches, purse ledger, user accounts).

Configuration Snapshots **do not** replace database backups and **never** overwrite transactional data.

## Security Guarantees
- Secret scrubbing (`app/services/snapshot_service.py`) removes passwords, hashes, JWT secrets, API keys, refresh tokens, MFA secrets, and stream keys prior to persistence or JSON export.
- Customer snapshots reject commercial escalation keys (`edition`, `entitlements`, `subscriptions`, `limits`, `ownership`). Restoring a customer snapshot **never** modifies the customer's seller-controlled edition, subscription status, commercial limits, or ownership.

## Restore Workflow
1. Select a snapshot -> click **Compare Live** to inspect path-level diffs (`GET /api/snapshots/{uid}/compare/live`).
2. Click **Restore** -> review the Preview Diff & Impact Notice (`GET /api/snapshots/{uid}/preview-restore`).
3. Confirm with your administrator password (`POST /api/snapshots/{uid}/restore`).
4. CricPulse validates schema & keys inside a nested DB transaction/savepoint, automatically creates a protected **Auto Pre-Restore Snapshot** (`is_auto_pre_restore=True`), applies the settings atomically, and logs the event to `AuditLog` (`SellerAuditLog` for platform snapshots).
5. Automatic pre-restore safety snapshots cannot be deleted within 24 hours.
