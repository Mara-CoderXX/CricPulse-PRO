# CricPulse Pro — Architecture Audit (Phase 0 Baseline)

**Audit Date:** 2026-12-18  
**Repository:** `/Users/satyamsinghxx/Desktop/auction antigravity`  
**Scope:** Complete source-verified mapping of the customer platform (`backend/`, `frontend/`), the separate licensing server (`seller_platform/`), deployment scripts (`scripts/`, `docker-compose.yml`), and baseline test execution.

---

## 1. Baseline Verification Results

All existing automated tests and production builds were executed prior to any code modifications:

| Component | Command | Result | Observed Details |
| :--- | :--- | :--- | :--- |
| Customer Backend (`backend/`) | `.venv/bin/pytest -v` | **PASSED** (12/12) | 12 tests across 6 test files (`test_auction_engine`, `test_auth_and_rbac`, `test_matches_and_commentary`, `test_realtime_websocket`, `test_registrations`, `test_subscriptions_and_seller`) in 7.69s |
| Seller Backend (`seller_platform/backend/`) | `../../backend/.venv/bin/pytest -v` | **PASSED** (1/1) | `test_seller_storefront_checkout_bundle_and_vendor_admin` passed in 0.70s |
| Customer Frontend (`frontend/`) | `npm test && npm run build` | **PASSED** (5/5 tests, build clean) | Vitest 2.1.9 (5 tests in `App.test.tsx`); `tsc -b && vite build` produced `frontend/dist` in 1.15s |
| Seller Frontend (`seller_platform/frontend/`) | `npm run build` | **PASSED** | `tsc -b && vite build` produced `seller_platform/frontend/dist` in 1.12s |

**Environment Notes:**
- Python 3.12.16 is active in `backend/.venv` with `bcrypt`, `PyJWT`, `SQLAlchemy`, `alembic`, `fastapi`, `httpx`, `pytest` installed.
- Noticeable warning in pytest: `StarletteDeprecationWarning` regarding `httpx` with `starlette.testclient`.
- Noticeable Vite build warning: `frontend/dist/assets/index-*.js` bundle is 547.49 kB (> 500 kB chunk warning).

---

## 2. Existing System Topology & Module Map

The repository currently consists of **two separate FastAPI + React applications**:

### 2.1 Customer Application (`backend/` + `frontend/`)
- **Entrypoint:** `backend/app/main.py`
  - Mounts `/uploads` (`StaticFiles`), 10 REST/WS routers (`/api/auth`, `/api/tournaments`, `/api/teams`, `/api/players`, `/api/auction`, `/api/reports`, `/api/system`, `/api/subscriptions`, `/api/broadcast`, `/api/matches`, `/ws/auction/{tournament_id}`, `/ws/match/{match_id}`, `/ws/broadcast/stream`), and serves `frontend/dist` SPA in single-server LAN mode.
- **Core Infrastructure (`backend/app/core/`):**
  - `config.py`: `Settings` (`pydantic_settings`), SQLite default (`auction.db`), `LICENSE_SERVER_URL = "http://127.0.0.1:8100"`, `AUTO_SEED_DEMO = True`.
  - `database.py`: SQLAlchemy `engine` (SQLite WAL + `foreign_keys=ON` or PostgreSQL pool), `SessionLocal`, `get_db`.
  - `security.py`: `ROLE_DEFINITIONS` (5 roles), bcrypt hashing, JWT access/refresh token creation & decoding.
- **Domain Services (`backend/app/services/`):**
  - `auction_engine.py`: Per-tournament `asyncio.Lock`, countdown loop task (`_countdown_loop`), `build_auction_state`, `start_auction`, `pause_auction`, `resume_auction`, `select_player_for_auction`, `place_bid`, `mark_player_sold`, `mark_player_unsold`, `undo_last_action`.
  - `ws_manager.py`: In-memory `ConnectionManager` grouped by `tournament_id`.
  - `email_service.py`: Resend API client + in-memory `_email_dispatch_log` fallback (`SystemConfig` overrides).
  - `utils.py`: `generate_qr_code`, `save_uploaded_file`, `log_audit`, `create_notification`, `compute_bid_increment`.
  - `seed.py`: `ensure_roles_and_permissions`, `ensure_subscription_plans`, `seed_demo_data`.
- **Frontend (`frontend/src/`):**
  - `App.tsx`: Routes `/`, `/login`, `/forgot-password`, `/register/team`, `/register/player`, `/matches`, `/admin`, `/auction/operator`, `/team`, `/player`, `/broadcast`, `/display/:tournamentId`, `/overlay/:tournamentId/*`.
  - `stores/`: `useAuthStore.ts` (localStorage JWT), `useAuctionStore.ts` (WebSocket + auto-reconnect), `useThemeStore.ts`, `useToastStore.ts`.
  - `pages/`: `LiveHubPage`, `AdminDashboardPage`, `AuctionOperatorPage`, `TeamDashboardPage`, `PlayerDashboardPage`, `BroadcastControlPage`, `MatchCenterPage`, `PublicDisplayPage`, `ObsOverlaysPage`, `TeamRegisterPage`, `PlayerRegisterPage`, `AuthPages`.

### 2.2 Separate Seller & License Server (`seller_platform/`)
- **Entrypoint:** `seller_platform/backend/app/main.py` (default port `8100`)
- **Models (`seller_platform/backend/app/models.py`):** `VendorAdmin`, `SubscriptionPlan`, `IssuedLicense`, `SellerConfig` in `seller_platform.db`.
- **Capabilities:**
  - Public storefront (`StorefrontPage.tsx`): 3 hardcoded plans (`league_standard`, `district_pro`, `mega_enterprise`), interactive demo tabs, Razorpay order/verify checkout, license key generation (`CRIC-...`), `.zip` deployment kit download (`/api/bundle/{license_key}`).
  - Remote verification API: `POST /api/license/verify` called by customer server (`backend/app/api/routes/subscriptions.py:126`).
  - Private vendor console (`VendorConsolePage.tsx` at `/vendor`): `VendorAdmin` JWT login, revenue & license summary, manual license issuance, license revoke/reactivate toggle, Razorpay & Resend key storage.

---

## 3. Detailed Architecture Findings

### Finding A1 — Product Branding & Naming Inconsistency
- **Existing implementation:** Application uses `"Satuu Bidder Pro"` across `README.md`, `backend/app/core/config.py:17`, `frontend/src/components/Layout.tsx:108`, `frontend/src/pages/AuthPages.tsx:63`, and `seller_platform/`, alongside `cricpulse` in `docker-compose.yml` and `email_service.py`.
- **Actual file location:** `README.md:1`, `backend/app/core/config.py:17`, `frontend/src/components/Layout.tsx:108`, `seller_platform/backend/app/config.py:16`.
- **Problem or limitation:** Inconsistent branding for the target product **CricPulse Pro**.
- **Recommended solution:** Align user-facing branding and configuration defaults cleanly to CricPulse / CricPulse Pro while preserving existing license key prefixes (`CRIC-...`) and backward-compatible API/DB identifiers.
- **Priority:** Medium.
- **Dependencies:** Frontend & docs updates.
- **Migration implications:** None (UI/config labels only).

---

### Finding A2 — Documentation vs Code Drift on RBAC Roles
- **Existing implementation:** `README.md:9` states "10-Role RBAC Security (`super_admin`, `tournament_admin`, `auctioneer`, `auction_operator`, `team_owner`, `team_bidder`, `player`, `registration_manager`, `broadcast_operator`, `viewer`)". However, the actual code implements **5 roles**: `super_admin`, `operator`, `team`, `player`, `viewer`.
- **Actual file location:** `backend/app/core/security.py:11-51`, `backend/app/api/deps.py:126-150`, `README.md:9`.
- **Problem or limitation:**
  1. Granular operational roles required by League/Professional/Enterprise editions (e.g., `tournament_admin`, `auctioneer`, `auction_operator`, `registration_manager`, `scorer`, `broadcast_operator`, `org_admin`) are collapsed into a single `operator` role.
  2. `require_permissions` (`deps.py:138`) is defined and `Permission`/`RolePermission` tables are seeded (`seed.py:14-57`), **but zero routes actually use `require_permissions`**; every route uses `require_roles(...)`.
- **Recommended solution:** Preserve the 5 core roles (`super_admin`, `operator`, `team`, `player`, `viewer`) for backward compatibility (and Simple Mode / existing tests) while expanding `ROLE_DEFINITIONS` and organisation-scoped role assignments to support granular roles (`org_admin`, `tournament_admin`, `auctioneer`, `auction_operator`, `registration_manager`, `scorer`, `broadcast_operator`) and enforcing `require_permissions` + organisation membership on routes.
- **Priority:** High.
- **Dependencies:** Multi-tenant organisation membership (`organisation_members`), Phase 2 & Phase 4.
- **Migration implications:** Additive role rows via `ensure_roles_and_permissions` and migration; existing `users.role_id` values remain valid.

---

### Finding A3 — Absence of Multi-Tenant Organisation Isolation
- **Existing implementation:** All tables (`tournaments`, `teams`, `players`, `matches`, `audit_logs`, `system_configs`, `subscription_licenses`) operate in a single shared global scope with no `organisations` table or `organisation_id` foreign keys.
- **Actual file location:** `backend/app/models/tournament.py:19`, `backend/app/models/team.py:18`, `backend/app/models/player.py:18`, `backend/app/models/match.py:14`, `backend/app/models/system.py:29,43`, `backend/app/models/subscription.py:33`, `backend/app/api/routes/subscriptions.py:46-74`.
- **Problem or limitation:**
  - Any `operator` can access and mutate every tournament, team, player, match, and audit log across the server (`reports.py:124` even fetches `AuditLog.tournament_id.is_(None)`).
  - `get_active_server_license` (`subscriptions.py:69`) falls back to the latest active license across the whole database regardless of customer/organisation.
  - Multiple independent customer organisations cannot safely share one deployment.
- **Recommended solution:** Introduce `organisations`, `organisation_members`, and `organisation_settings` tables; add `organisation_id` to `tournaments`, `subscriptions`, `audit_logs`, `notifications`, and tenant-scoped configs/snapshots; implement a central `get_tenant_context` dependency and enforce `organisation_id` filtering on all queries and writes.
- **Priority:** Critical.
- **Dependencies:** Phase 2 database migrations and backfill of existing seeded/live records to a default organisation.
- **Migration implications:** Backfill existing rows into a default `Organisation` before applying `NOT NULL` / indexed `organisation_id` constraints (two-step Alembic migration for SQLite & PostgreSQL compatibility).

---

### Finding A4 — Rudimentary Subscription & Licensing System (No Editions, Add-ons, Entitlements, or Usage Enforcement)
- **Existing implementation:**
  - `SubscriptionPlan` defines 3 hardcoded seeded plans (`league_standard`, `district_pro`, `mega_enterprise`) with `max_tournaments`, `max_teams`, `max_players`, and display-only `features_json` strings.
  - `require_active_subscription` (`subscriptions.py:77`) only checks whether *any* non-expired `SubscriptionLicense` exists.
- **Actual file location:** `backend/app/models/subscription.py:16-50`, `backend/app/services/seed.py:60-138`, `backend/app/api/routes/subscriptions.py:77-84`, `backend/app/api/routes/tournaments.py:88`, `backend/app/api/routes/auction.py:103`.
- **Problem or limitation:**
  1. `max_tournaments`, `max_teams`, and `max_players` are **never enforced** anywhere in `tournaments.py`, `teams.py`, or `players.py`.
  2. No feature catalogue, no machine-readable feature keys, no add-ons, no dependency rules, no trial configuration, no custom entitlements, no usage counters, no grandfathered contractual limit snapshots.
  3. Match scoring (`matches.py`), broadcast (`broadcast.py`), reports (`reports.py`), and CSV import/export (`players.py`) have zero entitlement checks.
- **Recommended solution:** Build a central Feature Catalogue (`features`), dynamic Edition system (`editions`, `edition_features` replacing hardcoded plans while keeping `SubscriptionPlan` compatibility), independent Add-ons (`addons`, `addon_features`, `organisation_addons`), customer subscription records with grandfathered limit snapshots (`organisation_subscriptions`), custom overrides (`custom_entitlements`), usage counters (`usage_counters`), and a single `EntitlementService` dependency used across backend routes.
- **Priority:** Critical.
- **Dependencies:** Multi-tenant `organisations` (Phase 2).
- **Migration implications:** Migrate existing `subscription_plans` and `subscription_licenses` cleanly into the new edition/subscription structures without breaking existing license keys.

---

### Finding A5 — Split Seller Architecture (`seller_platform/` vs `/seller` Requirement)
- **Existing implementation:** Seller/licensing administration lives in a separate codebase `seller_platform/` (`seller_platform/backend/app/main.py` + `seller_platform/frontend/`), while the customer backend explicitly lacks seller endpoints (verified by `test_subscriptions_and_seller.py:20-21` asserting `/api/seller/licenses` returns 404).
- **Actual file location:** `seller_platform/backend/app/main.py:1-611`, `seller_platform/frontend/src/pages/VendorConsolePage.tsx:1-185`, `backend/app/api/routes/subscriptions.py:124-140`, `backend/app/tests/test_subscriptions_and_seller.py:19-21`.
- **Problem or limitation:**
  - `seller_platform/` only manages `IssuedLicense`, static 3 plans, and Razorpay/Resend keys; it has no awareness of customer organisations, feature catalogue, add-ons, entitlements, usage limits, customer audit logs, global config, or MFA.
  - Multi-tenant SaaS operations require a dedicated `/seller` Control Centre inside the platform with strict server-side seller authentication (MFA + separate seller identities/tokens) to manage all editions, features, add-ons, customer entitlements, limits, subscriptions, global defaults, and audit logs.
- **Recommended solution:**
  - Implement `/seller` and `/api/seller/*` inside the unified platform backed by dedicated `seller_admins` + MFA (`TOTP` + backup codes) and completely isolated seller JWTs/sessions (never sharing roles with customer `users`).
  - Keep `POST /api/license/verify` compatibility (and sync/update `seller_platform` or document its role as an optional external storefront/license-issuance adapter for standalone offline LAN deployments) so offline/LAN license activation continues to work seamlessly.
  - Update `test_subscriptions_and_seller.py` to assert that customer tokens receive `401/403` on `/api/seller/*` (strictly forbidden to customer accounts!) rather than relying on `404` security-by-absence.
- **Priority:** Critical.
- **Dependencies:** Phase 2 commercial models, Phase 3 Seller Control Centre.
- **Migration implications:** Add `seller_admins` (with MFA fields) and seller audit/config tables; preserve `subscription_licenses` table for LAN license-key compatibility.

---

### Finding A6 — In-Process State & Multi-Worker Limitations
- **Existing implementation:**
  - `auction_engine.py:26-27` stores `_tournament_locks` (`asyncio.Lock`) and `_countdown_tasks` in process memory.
  - `ws_manager.py:12` stores `_rooms` in process memory.
  - `matches.py:25` stores `_match_ws_rooms` in process memory.
  - `deps.py:19` stores `_rate_buckets` in process memory.
  - `email_service.py:11` stores `_email_dispatch_log` in process memory.
- **Actual file location:** `backend/app/services/auction_engine.py:26-27`, `backend/app/services/ws_manager.py:12`, `backend/app/api/routes/matches.py:25`, `backend/app/api/deps.py:19`, `backend/app/services/email_service.py:11`.
- **Problem or limitation:** Fails under multi-worker Uvicorn/Gunicorn (`--workers > 1`) or multi-instance cloud deployments. Simultaneous bids across workers can race; WebSocket broadcasts only reach clients connected to the same worker process; rate limits can be bypassed across workers.
- **Recommended solution:**
  - Replace in-process auction locking with PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) inside atomic DB transactions + DB unique constraint on `(session_id, client_request_id)` (with clean fallback for SQLite single-writer LAN mode).
  - Add an abstracted Pub/Sub & RateLimiter layer supporting optional Redis (`REDIS_URL`) in multi-worker production while keeping zero-Redis in-process mode for offline LAN deployments.
- **Priority:** High.
- **Dependencies:** Phase 1 concurrency & rate-limiting refactor.
- **Migration implications:** Add `event_seq` column on `auction_sessions`, unique index on `bids(session_id, client_request_id)`, and immutable `auction_audit_events` table.

---

### Finding A7 — Monetary Precision (`float` Conversions on `Numeric(14, 2)`)
- **Existing implementation:** Models declare `Numeric(14, 2)` for purses, base prices, bids, and results, but `auction_engine.py`, `teams.py`, `players.py`, `tournaments.py`, and `reports.py` convert values to Python `float` before arithmetic and comparisons.
- **Actual file location:** `backend/app/services/auction_engine.py:105-116,581-605,654-693,887-891`, `backend/app/models/tournament.py:65,80,83`, `backend/app/models/team.py:47-49`, `backend/app/models/player.py:59-60`, `backend/app/models/auction.py:27,70,85-86,103,119-121`.
- **Problem or limitation:** Binary floating-point arithmetic can introduce rounding drift in financial ledgers, purse checks, and undo refunds.
- **Recommended solution:** Perform all backend monetary arithmetic in `decimal.Decimal` (quantized to 2 decimal places / integer paise minor units, storing `*_paise` BigInteger or exact `Decimal` with strict quantization) while preserving existing API response fields and historical DB amounts via non-destructive migration.
- **Priority:** High.
- **Dependencies:** Phase 1 financial integrity.
- **Migration implications:** Preserve existing `Numeric(14, 2)` data; if adding integer paise columns or normalizing arithmetic to `Decimal`, backfill via Alembic without altering historical values.

---

### Finding A8 — Duplicated / Incomplete Infrastructure & N+1 Query Patterns
- **Existing implementation:**
  - `matches.py` maintains its own `_match_ws_rooms` instead of reusing `ws_manager.py`.
  - Per-row queries inside loops in `teams.py:67-70`, `players.py:23-25`, `reports.py:67-69,93-95,130-131`, `auction_engine.py:132-133,177-179`, `matches.py:125-128`.
  - No onboarding state, no interface mode preference (`simple`/`advanced`/`professional`), no configuration snapshot/restore (only raw SQLite `.db` copy in `system.py`), no factory settings separation, no structured logging/request IDs, no DB health check query (`system.py:35` accepts `db` dependency without executing `SELECT 1`).
- **Actual file location:** `backend/app/api/routes/matches.py:25-37,125-128`, `backend/app/api/routes/system.py:34-42,85-140`, `backend/app/api/routes/reports.py:67-142`.
- **Problem or limitation:** Poor query scalability under large tournaments, incomplete operational observability, and missing SaaS product layers (onboarding, adaptive UX modes, configuration snapshots, factory settings).
- **Recommended solution:** Consolidate WebSocket room management, use eager loading / batch lookups, add `SELECT 1` DB health check + structured JSON logging with correlation IDs, and implement Phases 4–7 incrementally.
- **Priority:** Medium–High.
- **Dependencies:** Phases 1–7.
- **Migration implications:** Additive tables for onboarding, snapshots, settings, and factory configs.

---

### Finding A9 — Frontend UX & Architectural Limitations
- **Existing implementation:**
  - `Layout.tsx:45-89` shows a flat role-based nav list with no edition/entitlement awareness and no interface mode switcher.
  - `LiveHubPage.tsx:39`, `AdminDashboardPage.tsx:36`, `AuctionOperatorPage.tsx:34`, `BroadcastControlPage.tsx:27`, `MatchCenterPage.tsx:28` default/hardcode tournament ID `1` or `tournaments[0]`.
  - `AdminDashboardPage.tsx:157,271` uses blocking browser `window.prompt` / `window.confirm`.
  - `AuctionOperatorPage.tsx` triggers `SOLD` / `UNSOLD` on single click without confirmation guard, lacks keyboard shortcuts, and lacks reconnect sequence/stale-state indicator.
  - `AuthPages.tsx:110-137` always renders the Quick Demo Role Switcher with hardcoded password `Cricket@2026`.
  - `PlayerDashboardPage.tsx:104` displays self-reported stats as `"Verified Career Statistics"` even when unverified or incomplete.
- **Actual file location:** `frontend/src/components/Layout.tsx`, `frontend/src/pages/AdminDashboardPage.tsx`, `frontend/src/pages/AuctionOperatorPage.tsx`, `frontend/src/pages/AuthPages.tsx`, `frontend/src/pages/PlayerDashboardPage.tsx`.
- **Problem or limitation:** Overwhelms novice village organisers while lacking enterprise structure, risks accidental auction errors, leaks demo credentials in production UI, and couples UI directly to roles without entitlements or interface modes.
- **Recommended solution:** Implement adaptive Simple/Advanced/Professional modes, guided `/onboarding` wizard, dynamic entitlement-driven navigation, proper modal confirmations, keyboard shortcuts & undo safety in Auction Console, environment-gated demo panel, and clear distinction between self-reported vs match-derived player analytics.
- **Priority:** High.
- **Dependencies:** Phases 2–7.
- **Migration implications:** User preference & organisation mode fields in DB.
