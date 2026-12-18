# CricPulse Pro — Prioritised Implementation Roadmap

**Baseline Status:** Phase 0 Complete (All 12 backend tests, 1 seller test, 5 frontend tests, and both frontend builds passing).

---

## Architectural Decision Notes (Pre-Implementation Summary)

1. **Seller Control Centre Integration (`/seller` + `seller_platform` compatibility):**
   - **Option A:** Keep `seller_platform/` completely isolated on port 8100 and build nothing in the main app. *(Fails Part 5 & Part 15 requirements for `/seller` portal, organisation-level entitlements, customer/edition/feature/add-on management, and customer-vs-seller isolation tests inside the SaaS app.)*
   - **Option B (Recommended):** Implement `/seller` and `/api/seller/*` inside the unified CricPulse SaaS application with a completely separate `seller_admins` table, MFA (TOTP), dedicated seller JWTs (`aud: "seller"`), and strict server-side seller authorization (never accessible by customer `super_admin` or `org_admin` tokens). Preserve `POST /api/subscriptions/activate` remote license-key verification (`LICENSE_SERVER_URL`) so standalone LAN installations and `seller_platform/` remain compatible.
2. **Multi-Worker Concurrency & Offline LAN Dual-Profile:**
   - **Option A:** Require Redis + Celery/event-sourcing everywhere. *(Violates Part 16 & Rule 19: breaks zero-dependency offline LAN tournament deployments.)*
   - **Option B (Recommended):** Use PostgreSQL `SELECT ... FOR UPDATE` row-level locking + DB unique idempotency constraints for auction concurrency (works in single- and multi-worker PostgreSQL, and safely serializes in SQLite WAL for LAN), paired with an optional `REDIS_URL` adapter for cross-worker WebSocket Pub/Sub and distributed rate limiting that gracefully falls back to in-process mode when `REDIS_URL` is unset.

---

## Phased Execution Plan

### Phase 1 — Critical Security & Stability
**Affected Files:**
- `backend/app/core/config.py`, `backend/app/core/security.py`, `backend/app/core/rate_limit.py` (new), `backend/app/core/logging.py` (new)
- `backend/app/models/auth.py`, `backend/app/models/auction.py`, `backend/alembic/versions/`
- `backend/app/api/deps.py`, `backend/app/api/routes/auth.py`, `backend/app/api/routes/auction.py`, `backend/app/api/routes/matches.py`, `backend/app/api/routes/broadcast.py`, `backend/app/api/routes/teams.py`, `backend/app/api/routes/players.py`, `backend/app/api/routes/system.py`
- `backend/app/services/auction_engine.py`, `backend/app/services/ws_manager.py`, `backend/app/services/utils.py`
- `backend/app/main.py`, `docker-compose.yml`, `seller_platform/backend/app/main.py`
- `frontend/src/lib/api.ts`, `frontend/src/stores/useAuthStore.ts`, `frontend/src/pages/AuthPages.tsx`, `frontend/src/stores/useAuctionStore.ts`

**Deliverables:**
1. Production secret validation & `AUTO_SEED_DEMO` production gating + removal of hardcoded bidder/vendor fallback passwords.
2. Refresh token storage, `/api/auth/refresh` rotation, reuse detection, full session revocation on logout/password reset, SHA-256 hashed reset tokens, rate-limited reset endpoints, optional HttpOnly cookie + CSRF support.
3. Authenticated WebSockets (`/ws/auction/{id}`, `/ws/match/{id}`) with separate public display/OBS token mode that strips private operational data, connection/message-size limits, and monotonic `event_seq` for reconnect gap detection.
4. Authenticated & entitlement-gated `/ws/broadcast/stream` with strict RTMP/RTMPS URL & DNS-resolved private-IP SSRF blocking, concurrent FFmpeg cap, stream duration/chunk caps, scrubbed error logs, and clean process teardown.
5. Database row-level locking (`FOR UPDATE`), DB-enforced `(session_id, client_request_id)` idempotency, `Decimal` monetary arithmetic, and `auction_audit_events` append-only ledger.
6. Streaming upload size validation + magic-byte/MIME verification + private document gating + CSV export formula-injection sanitization + path-traversal guards.
7. Proxy-aware IP resolution + Redis/in-memory rate limiter + structured JSON logging with request correlation IDs + `SELECT 1` DB health check + disable `create_all()` in production.
8. Gate sandbox checkout in `seller_platform` so unconfigured live gateways cannot mint free licenses in production.

---

### Phase 2 — Multi-Tenancy, Commercial Editions, Add-ons & Entitlement Engine
**Affected Files:**
- `backend/app/models/tenant.py` (new), `backend/app/models/commercial.py` (new), `backend/app/models/__init__.py`
- `backend/app/models/tournament.py`, `backend/app/models/system.py`, `backend/app/models/subscription.py`
- `backend/app/services/entitlements.py` (new), `backend/app/services/feature_registry.py` (new), `backend/app/services/seed.py`
- `backend/app/api/deps.py`, `backend/app/api/routes/tournaments.py`, `teams.py`, `players.py`, `auction.py`, `matches.py`, `broadcast.py`, `reports.py`, `subscriptions.py`
- `backend/alembic/versions/`

**Deliverables:**
1. `organisations`, `organisation_members`, `organisation_settings` tables and `organisation_id` tenant scoping across all customer data queries & writes.
2. Central Feature Catalogue (18+ modules with categories, dependencies, default edition mappings, add-on eligibility, retirement flags).
3. Configurable Editions (`starter`, `league`, `professional`, `enterprise`) with dynamic pricing, trials, support levels, storage allowances, and dynamic limits.
4. Independent Add-ons + dependency validation (e.g., `advanced_auction` -> `auction_engine`, `obs_integration` -> `broadcast_studio`, `federation_management` -> `multi_tournament`).
5. `EntitlementService` calculating effective entitlements + grandfathered limits + custom overrides + usage counters (`UsageCounter`) + limit-exceeded structured responses with upgrade paths.
6. Enforce entitlements & usage limits across tournament creation, team registration, player registration/CSV import, match scoring, commentary, broadcast studio, OBS overlays, reports, and user creation.
7. Expand RBAC roles cleanly (`org_admin`, `tournament_admin`, `auctioneer`, `auction_operator`, `registration_manager`, `scorer`, `broadcast_operator` alongside existing 5 roles) and enforce `require_permissions` + org membership.

---

### Phase 3 — Separate Seller Control Centre (`/seller`)
**Affected Files:**
- `backend/app/models/seller.py` (new), `backend/app/api/routes/seller.py` (new), `backend/app/services/seller_service.py` (new)
- `frontend/src/pages/seller/*` (new), `frontend/src/App.tsx`

**Deliverables:**
1. Independent `seller_admins` authentication with TOTP MFA setup/verification, recovery codes, rate limiting, and separate seller JWTs (`aud="seller"`).
2. Strict server-side seller guard rejecting all customer tokens (`401`/`403`) on `/api/seller/*`.
3. `/seller` React Portal with all 10 required sections:
   - Overview (customer counts, edition/add-on distribution, usage, system health, recent activities — zero fabricated revenue).
   - Customer Management (search, filters, suspend/reactivate without data deletion, trial config, edition switch, add-on grants/revokes, custom entitlements, limit overrides, audit view).
   - Edition Management (CRUD, pricing, features, limits, trials, enable/disable).
   - Feature Catalogue (CRUD, dependencies, global enable/disable with impact warning, retirement).
   - Add-on Management (CRUD, feature mapping, pricing, dependency validation, promo/temp grants).
   - Entitlement Preview & Tester.
   - Usage Limit Manager & Grandfathered Subscription support.
   - Subscription Management (manual, trial, monthly/annual, upgrades, downgrades, grace period, expiry, renewal, license key sync).
   - Global Configuration (defaults, maintenance mode, notifications, security policy — zero secrets leaked).
   - Seller Audit Logs (sanitized).

---

### Phase 4 — Customer Experience, Adaptive Modes & Settings Hierarchy
**Affected Files:**
- `frontend/src/components/Layout.tsx`, `frontend/src/stores/useModeStore.ts` (new), `frontend/src/pages/SettingsPage.tsx` (new), `frontend/src/pages/WorkspaceDashboardPage.tsx` (new)
- `backend/app/api/routes/settings.py` (new), `backend/app/api/routes/auth.py`

**Deliverables:**
1. Adaptive Interface Modes: **Simple**, **Advanced**, **Professional** (persisted per-user + org default, easy switch back to Simple Mode, never bypassing entitlements/permissions).
2. Dynamic navigation generated from `effective_entitlements` + `user.permissions` + `interface_mode`.
3. 3-tier Settings Hierarchy:
   - **Basic Settings** (org profile, tournament prefs, scoring basics, language, theme, notifications, timezone).
   - **Advanced Settings** (auction rules, bid increments, squad/purse rules, commentary, role/permission management, integrations, broadcast, export prefs — filtered by entitlements).
   - **Factory Settings** (separate customer-level and seller/platform-level factory areas; recent password/MFA re-auth, diagnostics, safe configuration reset, explicit confirmation).

---

### Phase 5 — Guided Customer Onboarding Wizard (`/onboarding`)
**Affected Files:**
- `backend/app/api/routes/onboarding.py` (new), `frontend/src/pages/OnboardingPage.tsx` (new)

**Deliverables:**
1. 8-step mobile-responsive onboarding wizard (`/onboarding`) auto-triggered on first admin login when incomplete and accessible to revisit later.
2. Autosave & resume across steps: Welcome -> Org Profile -> Tournament Requirements -> Interface Preference -> Edition & Feature Suggestions -> Essential Rules -> Team Invitations (skippable) -> Completion Summary.

---

### Phase 6 — Configuration Snapshot & Restore System
**Affected Files:**
- `backend/app/services/snapshot_service.py` (new), `backend/app/api/routes/snapshots.py` (new)
- `frontend/src/components/SnapshotManager.tsx` (new)

**Deliverables:**
1. Customer-scoped & Platform-scoped configuration snapshots (distinct from Database Backup/Restore).
2. Secret scrubbing (never store passwords, hashes, JWT secrets, API keys, tokens, private keys).
3. Diff comparison view, JSON export/import, transactional restore with automatic pre-restore snapshot, validation + rollback on failure, and preservation of seller-controlled entitlements/subscriptions/limits/security policies.

---

### Phase 7 — Product Experience Improvements
**Affected Files:**
- `frontend/src/pages/AuctionOperatorPage.tsx`, `frontend/src/pages/PublicTournamentPage.tsx` (new), `frontend/src/pages/AnalyticsPage.tsx` (new), `frontend/src/pages/SponsorshipFinancePage.tsx` (new)
- `backend/app/api/routes/analytics.py` (new), `backend/app/api/routes/sponsorship.py` (new), `backend/app/api/routes/finance.py` (new)

**Deliverables:**
1. Auction Operator UX upgrades: keyboard shortcuts, sold/unsold confirmation guard, connection/sequence stale-state banner, activity timeline, quick bid controls.
2. Shareable Public Tournament Page (`/tournaments/:id/public`) respecting publication & privacy flags.
3. Structured Player Analytics (computed from recorded match ball events, with clear data-completeness indicators and zero fabricated metrics).
4. Entitlement-gated Sponsorship Manager and Tournament Financial Suite.

---

### Phase 8 — Production Validation & Final Deliverables
**Deliverables:**
1. Complete backend + frontend test suites covering all 12 critical integration scenarios and unit/component suites.
2. Production frontend build, Alembic upgrade/downgrade migration tests, Docker & Nginx verification.
3. All required documentation:
   - `docs/IMPLEMENTATION_CHANGELOG.md`
   - `docs/PRODUCTION_READINESS_REPORT.md`
   - `docs/SELLER_CONTROL_CENTRE_GUIDE.md`
   - `docs/CUSTOMER_ONBOARDING_GUIDE.md`
   - `docs/CONFIGURATION_SNAPSHOT_GUIDE.md`
   - `docs/DEPLOYMENT_AND_RECOVERY_GUIDE.md`
   - Updated `README.md`.
