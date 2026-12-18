# CricPulse Pro — Database Architecture & Migration Plan (Phase 0 Baseline)

**Audit Date:** 2026-12-18  
**Current Alembic Head:** `4b3990a2d7ab` (`add_system_configs`)  
**Supported Engines:** SQLite (WAL mode for Local/LAN) and PostgreSQL 16 (Production/Multi-worker).

---

## 1. Existing Schema Inventory (Verified Against Source & Migrations)

### 1.1 Customer Database (`backend/app/models/` — 29 Tables)
1. **Auth & RBAC (`models/auth.py`, rev `7fa75f2a1b5b`):**
   - `roles`, `permissions`, `role_permissions`, `users`, `user_sessions`, `password_reset_tokens`.
2. **Tournaments (`models/tournament.py`, rev `7fa75f2a1b5b`):**
   - `tournaments`, `tournament_admins`, `player_categories`, `auction_settings`.
3. **Teams (`models/team.py`, rev `7fa75f2a1b5b`):**
   - `teams` (`initial_purse`, `spent_purse`, `remaining_purse` as `Numeric(14,2)`), `team_members`, `team_bidders`.
4. **Players (`models/player.py`, rev `7fa75f2a1b5b`):**
   - `players` (`base_price`, `sold_price` as `Numeric(14,2)`), `player_registrations`.
5. **Auction (`models/auction.py`, rev `7fa75f2a1b5b`):**
   - `auction_sessions`, `auction_queue`, `bids`, `auction_results`, `team_squads`, `purse_transactions`.
6. **Subscriptions (`models/subscription.py`, rev `af2bee534427`):**
   - `subscription_plans`, `subscription_licenses`.
7. **Matches & Commentary (`models/match.py`, rev `dc2edf98a497`):**
   - `matches`, `match_innings`, `ball_events`.
8. **System (`models/system.py`, rev `4b3990a2d7ab`):**
   - `notifications`, `audit_logs`, `system_configs`.

### 1.2 Seller Database (`seller_platform/backend/app/models.py` — 4 Tables)
- `vendor_admins`, `subscription_plans`, `issued_licenses`, `seller_configs` (unversioned via `create_all()`).

---

## 2. Database Limitations & Relationships Audit

| # | Area | Actual File / Table | Problem / Limitation | Target Fix |
| :--- | :--- | :--- | :--- | :--- |
| D1 | Multi-Tenancy | `tournaments`, `users`, `teams`, `players`, `matches`, `audit_logs`, `system_configs`, `subscription_licenses` | Zero `organisation_id` ownership; global unique constraints on `users.email`, `teams.team_code`, `players.player_code` risk cross-tenant collisions or leaks | Introduce `organisations`, `organisation_members`, `organisation_settings`; scope tenant-owned records with `organisation_id` FK and composite/scoped constraints |
| D2 | Auction Concurrency | `bids`, `auction_sessions` (`models/auction.py`) | No unique constraint on `(session_id, client_request_id)`; no `event_seq` monotonic sequence column; no immutable `auction_audit_events` | Add `event_seq` to `auction_sessions`, partial/unique constraint on `(session_id, client_request_id)`, and `auction_audit_events` table |
| D3 | Monetary Precision | `teams`, `players`, `auction_settings`, `player_categories`, `bids`, `auction_results`, `team_squads`, `purse_transactions` | `Numeric(14, 2)` read/written via Python `float` | Enforce `Decimal` quantization (0.01 / integer paise minor units) and add optional `*_paise` / strict `Decimal` handling without mutating historical amounts |
| D4 | Commercial Catalogue | `subscription_plans`, `subscription_licenses` (`models/subscription.py`) | Hardcoded 3 plans; no `editions`, `features`, `edition_features`, `addons`, `addon_features`, `organisation_subscriptions`, `custom_entitlements`, `usage_counters` | Create normalized commercial tables while migrating existing `subscription_plans` and `subscription_licenses` cleanly |
| D5 | Auth Sessions & Reset | `user_sessions`, `password_reset_tokens` (`models/auth.py`) | No refresh token JTI hash or token-family tracking; plaintext reset token | Add `refresh_jti_hash`, `family_id`, `rotated_at` to `user_sessions`; store SHA-256 hash in `password_reset_tokens.token_hash` |
| D6 | Seller Auth & Global Config | Missing in `backend/` | Seller admin & MFA records live outside main DB | Add `seller_admins`, `seller_sessions`, `seller_audit_logs`, `global_configs` |
| D7 | Onboarding & UX Modes | Missing in `backend/` | No persistence for onboarding wizard progress or user/org interface mode (`simple`/`advanced`/`professional`) | Add `onboarding_progress`, `user_preferences`, `organisation_settings` |
| D8 | Config Snapshots | Missing in `backend/` | No configuration snapshot/comparison/restore tables | Add `configuration_snapshots` (with `scope`, `organisation_id`, `schema_version`, `config_json`, `change_summary`, `pre_restore_snapshot_id`) |
| D9 | Sponsorship & Finance | Missing in `backend/` | Required for Professional/Enterprise editions (Sponsorship Manager & Financial Suite) | Add `sponsors`, `sponsor_placements`, `tournament_financial_entries` |

---

## 3. Target Schema Additions (Incremental Alembic Migrations)

All migrations will use `render_as_batch=True` in `alembic/env.py` so both SQLite (LAN/tests) and PostgreSQL (production) upgrade and downgrade cleanly.

### Migration Group 1 (Phase 1 — Security, Auth & Auction Integrity)
- `user_sessions`: add `refresh_jti_hash` (`String(128)`, nullable, indexed), `family_id` (`String(64)`, nullable, indexed), `rotated_at` (`DateTime(timezone=True)`, nullable).
- `password_reset_tokens`: add `token_hash` (`String(128)`, nullable, indexed); migrate/invalidate legacy tokens cleanly.
- `auction_sessions`: add `event_seq` (`Integer`, default `0`, not null).
- `bids`: add `UniqueConstraint("session_id", "client_request_id", name="uq_bid_session_client_req")` (PostgreSQL/SQLite allow multiple NULLs).
- `auction_audit_events`: immutable append-only ledger (`id`, `tournament_id`, `session_id`, `seq`, `user_id`, `event_type`, `previous_state_json`, `new_state_json`, `transaction_ref`, `client_request_id`, `created_at`).

### Migration Group 2 (Phase 2 — Multi-Tenancy & Commercial Entitlement Engine)
- `organisations`: `id`, `name`, `slug` (unique), `org_type`, `logo_url`, `location`, `contact_email`, `contact_phone`, `status` (`active`, `suspended`), `default_interface_mode` (`simple`), `onboarding_completed`, `created_at`, `updated_at`.
- `organisation_members`: `id`, `organisation_id` FK, `user_id` FK, `role_id` FK, `is_default`, `is_active`, `created_at` (unique `(organisation_id, user_id)`).
- `organisation_settings`: `id`, `organisation_id` FK (unique), `interface_mode`, `branding_json`, `basic_settings_json`, `advanced_settings_json`, `factory_config_json`, `factory_pin_hash`, `updated_at`.
- Add `organisation_id` FK (nullable first -> backfilled to default org -> indexed) on: `tournaments`, `subscription_licenses`, `audit_logs`, `notifications`, `system_configs` (or separate org-scoped configs).
- `features`: `id`, `key` (unique), `name`, `description`, `category`, `dependencies_json`, `config_schema_json`, `is_active`, `is_addon_eligible`, `is_retired`, `created_at`, `updated_at`.
- `editions`: `id`, `code` (unique: `starter`, `league`, `professional`, `enterprise`), `name`, `description`, `customer_description`, `monthly_price_inr` (`Numeric(12,2)`), `annual_price_inr` (`Numeric(12,2)`), `trial_days`, `trial_enabled`, `is_active_for_purchase`, `support_level`, `storage_limit_mb`, `limits_json` (`max_active_tournaments`, `max_total_tournaments`, `max_teams_per_tournament`, `max_players_per_tournament`, `max_users`, `max_concurrent_matches`, `max_broadcast_sessions`, `api_rate_limit`), `sort_order`, `created_at`, `updated_at`.
- `edition_features`: `id`, `edition_id` FK, `feature_id` FK (unique `(edition_id, feature_id)`).
- `addons`: `id`, `code` (unique), `name`, `description`, `monthly_price_inr`, `annual_price_inr`, `one_time_price_inr`, `billing_type`, `is_active`, `dependencies_json`, `created_at`.
- `addon_features`: `id`, `addon_id` FK, `feature_id` FK (unique `(addon_id, feature_id)`).
- `organisation_subscriptions`: `id`, `organisation_id` FK, `edition_id` FK, `billing_cycle` (`monthly`, `annual`, `trial`, `manual`), `status` (`active`, `trialing`, `grace`, `past_due`, `expired`, `cancelled`, `suspended`), `started_at`, `expires_at`, `grace_ends_at`, `grandfathered_limits_json` (locks agreed contractual limits at purchase/renewal!), `seller_override_limits_json`, `license_id` FK (nullable link to `subscription_licenses`), `created_at`, `updated_at`.
- `organisation_addons`: `id`, `organisation_id` FK, `addon_id` FK, `source` (`purchased`, `promotional`, `temporary`, `custom`), `status`, `starts_at`, `expires_at`, `granted_by_seller_id`, `created_at`.
- `custom_entitlements`: `id`, `organisation_id` FK, `feature_id` FK, `enabled` (`Boolean`), `reason`, `expires_at`, `approved_by_seller_id`, `created_at`.
- `usage_counters`: `id`, `organisation_id` FK, `metric_key`, `current_value`, `updated_at` (unique `(organisation_id, metric_key)`).

### Migration Group 3 (Phase 3 — Seller Control Centre & Global Config)
- `seller_admins`: `id`, `email`, `username`, `full_name`, `hashed_password`, `mfa_enabled`, `mfa_secret_encrypted`, `mfa_recovery_hashes_json`, `failed_attempts`, `locked_until`, `is_active`, `created_at`.
- `seller_sessions`: `id`, `seller_id` FK, `jti`, `refresh_jti_hash`, `mfa_verified`, `is_revoked`, `expires_at`, `ip_address`, `created_at`.
- `seller_audit_logs`: `id`, `seller_id` FK, `target_organisation_id` FK, `action`, `entity_type`, `entity_id`, `metadata_json`, `ip_address`, `created_at`.
- `global_configs`: `id`, `key` (unique), `value_json`, `is_sensitive`, `updated_by_seller_id`, `updated_at`.

### Migration Group 4 (Phase 4–7 — Onboarding, Snapshots, Sponsorship & Finance)
- `user_preferences`: `id`, `user_id` FK (unique), `interface_mode`, `theme`, `locale`, `timezone`, `notifications_json`, `updated_at`.
- `onboarding_progress`: `id`, `organisation_id` FK (unique), `current_step`, `completed_steps_json`, `draft_data_json`, `is_completed`, `completed_at`, `updated_at`.
- `configuration_snapshots`: `id`, `uid` (UUID string), `scope` (`customer`, `platform`), `organisation_id` FK (nullable), `name`, `description`, `config_version`, `schema_version`, `config_json`, `change_summary_json`, `created_by_user_id`, `created_by_seller_id`, `is_pre_restore`, `created_at`.
- `sponsors` & `sponsor_placements`: `id`, `organisation_id` FK, `tournament_id` FK, `name`, `tier`, `logo_url`, `website_url`, `slot_type`, `impressions_count`, `is_active`, `created_at`.
- `tournament_financial_entries`: `id`, `organisation_id` FK, `tournament_id` FK, `entry_type` (`income`, `expense`), `category`, `description`, `amount_inr` (`Numeric(14,2)`), `recorded_by`, `recorded_at`.

---

## 4. Data Preservation & Rollback Strategy

1. **Non-destructive backfill:** Existing `Tournament`, `Team`, `Player`, `Match`, and `SubscriptionLicense` records are automatically assigned to a seeded default `Organisation` (`"Metro Premier League Committee"` in demo/existing DBs) during migration upgrade.
2. **Existing License Compatibility:** `subscription_plans` and `subscription_licenses` remain intact; existing keys such as `CRIC-DIST-DEMO-2026` map cleanly to `editions` (`district_pro` -> `professional` or mapped edition record) via an explicit mapping migration.
3. **Monetary Integrity:** No historical `Numeric(14, 2)` columns are altered in-place in a lossy way; arithmetic switches to `Decimal` quantization (`0.01`) ensuring exact equality with stored records.
4. **Backup First:** Every migration step in deployment docs runs `./scripts/backup_db.sh` (SQLite) or `pg_dump` (PostgreSQL) before `alembic upgrade head`, and each revision implements `downgrade()`.
