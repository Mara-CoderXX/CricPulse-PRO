# CricPulse Pro — Implementation Changelog

## Phase 1: Critical Security & Stability
- **Secrets & Production Guardrails** (`backend/app/core/config.py`): Added `validate_production_security()` rejecting weak/default `SECRET_KEY` and `AUTO_SEED_DEMO=True` in `ENVIRONMENT=production`; added `ALLOW_OFFLINE_RESET_TOKEN_RESPONSE`, `RUN_CREATE_ALL`, `TRUSTED_PROXIES`, `REDIS_URL`, `ALLOW_PRIVATE_RTMP_TARGETS`.
- **Auth & Token Lifecycle** (`backend/app/api/routes/auth.py`, `backend/app/api/deps.py`, `backend/app/models/auth.py`): Added `POST /api/auth/refresh` with refresh JTI rotation, `family_id` tracking, reuse detection/revocation, SHA-256 hashed `PasswordResetToken`, HttpOnly cookie support + `cricpulse_csrf` / `X-CSRF-Token` validation, and proxy-aware `RateLimiter`.
- **WebSocket & Broadcast Security** (`backend/app/api/routes/auction.py`, `matches.py`, `broadcast.py`): Enforced authentication prior to `websocket.accept()` on operational rooms (`/ws/auction/{id}`, `/ws/match/{id}`, `/ws/broadcast/stream`), separated sanitized read-only `/ws/public/auction/{id}` and `/ws/public/match/{id}` streams, added DNS-resolving SSRF guard `validate_rtmp_destination`, process concurrency caps, and stream-key redaction in logs/errors.
- **Auction Concurrency & Monetary Precision** (`backend/app/services/auction_engine.py`, `backend/app/models/auction.py`): Switched monetary calculations to `Decimal`, added PostgreSQL `with_for_update()` row locking + SQLite/process lock coordination, `uq_bid_session_client_req` database uniqueness for idempotency, monotonic `event_seq`, and immutable `AuctionAuditEvent` logging.
- **Uploads & Path Traversal** (`backend/app/services/utils.py`, `backend/app/main.py`): Added bounded upload reads, Pillow/magic-byte validation with EXIF stripping, SVG/executable rejection, and authenticated `/uploads/docs/{path}` downloads.
- **Structured Logging** (`backend/app/core/logging_config.py`): Added correlation request IDs (`X-Request-ID`), JSON structured logging, and `sanitize_log_data()`.

## Phase 2: Multi-Tenant & Commercial Entitlement Architecture
- **Multi-Tenant Data Model** (`backend/app/models/tenant.py`): Created `Organisation`, `OrganisationMember`, `OrganisationSetting`, `UserPreference`; added `organisation_id` foreign keys across tournaments, licenses, notifications, and audit logs (`p2b3c4d5e6f7`).
- **Configurable Commercial Catalogue & Engine** (`backend/app/models/commercial.py`, `backend/app/services/feature_registry.py`, `backend/app/services/entitlements.py`): Added database-backed `Feature`, `Edition`, `EditionFeature`, `Addon`, `AddonFeature`, `OrganisationSubscription`, `OrganisationAddon`, `CustomEntitlement`, `UsageCounter`. Seeded 19 features, 4 initial editions (`starter`, `league`, `professional`, `enterprise`), and 7 add-ons with transitive dependency validation (`validate_feature_dependencies`), grandfathering support (`grandfathered_limits_json`), and `require_feature()` / `check_usage_limit()` enforcement across API routes.

## Phase 3: Separate Seller Control Centre
- **Isolated Seller Portal** (`backend/app/models/seller.py`, `backend/app/core/mfa.py`, `backend/app/api/routes/seller.py`, `frontend/src/pages/SellerPortalPage.tsx`): Built dedicated `/seller` UI and `/api/seller/*` API using separate `SellerAdmin` accounts, RFC 6238 TOTP MFA + recovery codes, account lockout, and isolated `aud="seller"` JWTs rejecting customer tokens (`401`/`403`). Implemented Overview, Customer lifecycle + soft suspension, Edition builder, Feature catalogue (+ impact preview confirmation), Add-on builder, Entitlements, Limits/Overrides, Global Config, Platform Factory Defaults reset, and `SellerAuditLog`. Added CLI bootstrap service `backend/app/services/bootstrap_seller.py`.

## Phase 4: Customer Workspace, Adaptive Modes & Settings Hierarchy
- **Settings & Modes API** (`backend/app/api/routes/settings.py`): Implemented `GET/PUT /api/settings`, per-user and org-default `interface_mode` (`simple`, `advanced`, `professional`), Basic & entitlement-checked Advanced settings, and Customer Factory Settings (`/api/settings/factory/*`) with recent password unlock (`customer_factory` token), rate limiting, non-secret diagnostics, and protected configuration reset.
- **Dynamic Customer Frontend** (`frontend/src/stores/useEntitlementStore.ts`, `frontend/src/components/Layout.tsx`, `frontend/src/pages/SettingsPage.tsx`): Mode-aware, entitlement-filtered, permission-filtered navigation with one-click "Return to Simple Mode" and near-limit usage banners.

## Phase 5: Guided Customer First-Time Setup Wizard
- **Onboarding API & UI** (`backend/app/models/tenant.py` `OnboardingProgress`, `backend/app/api/routes/onboarding.py`, `frontend/src/pages/OnboardingPage.tsx`): Implemented 8-step `/onboarding` wizard with step autosave/resume, capacity limit advisories, non-coercive add-on recommendations, RBAC staff invitations, and initial tournament creation.

## Phase 6: Configuration Snapshot & Restore System
- **Snapshot Engine** (`backend/app/models/snapshot.py`, `backend/app/services/snapshot_service.py`, `backend/app/api/routes/snapshots.py`): Implemented customer (`/api/snapshots`) and platform (`/api/seller/snapshots`) snapshots with secret scrubbing, schema validation, diff comparison (`compare`), JSON export/import, automatic pre-restore safety snapshots, transactional savepoint rollback, and strict isolation from commercial entitlements/limits/ownership.

## Phase 7: Product Experience Improvements
- **Auction Operator UX** (`frontend/src/pages/AuctionOperatorPage.tsx`): Added `B`/`Space`/`Esc` keyboard shortcuts, explicit Sold/Unsold confirmation guard, and `isStale` WS reconnect alert.
- **Public Portal, Analytics, Sponsorship & Finance** (`backend/app/models/operations.py`, `backend/app/api/routes/operations.py`, `frontend/src/pages/PublicTournamentPage.tsx`, `AnalyticsPage.tsx`, `SponsorshipFinancePage.tsx`): Added non-PII public tournament pages, `BallEvent`-derived Player Analytics with explicit `data_completeness` notices, Sponsorship Manager, and integer-paise Tournament Financial Suite gated by commercial entitlements.

---

## Product Refinement, Modularisation & UX Transformation (Phases A–L)

### Phase A & B: Seller Navigation, Action Hierarchy & Structured Commercial Management
- **Grouped Seller Navigation & Breadcrumbs** (`frontend/src/components/seller/SellerNav.tsx`, `SellerPortalPage.tsx`, `Primitives.tsx`): Replaced overflowing horizontal tabs with a collapsible grouped sidebar (`Overview`, `Customers`, `Commercial`, `Platform Config`, `Operations`, `Account`), search jump filter, mobile slide-over drawer, slim breadcrumb header, 3-dot `ActionMenu`, and `ConfirmDialog`.
- **Separated Subscriptions, Entitlements & Usage Limits** (`frontend/src/components/seller/CustomerDetailWorkspace.tsx`, `backend/app/api/routes/seller.py`): Built 5-tab customer detail (`Overview`, `Subscription`, `Entitlements`, `Usage & Limits`, `Activity`), `POST /api/seller/customers/{org_id}/subscription/preview` pre-confirmation impact diff, and `PATCH /api/seller/customers/{org_id}/limits` capacity management without duplicate configuration.

### Phase C & D: Independent Commercial Modules & Adaptive Broadcast Workspaces
- **Decoupled Module Editions** (`backend/app/services/feature_registry.py`, `auction.py`, `matches.py`): Added configurable editions `bidding_only`, `bidding_broadcast`, `match_only`, and `match_broadcast`; enforced `auction_engine` vs `live_scoring` independence across backend routes and `summarize_module_access`.
- **Context- & Environment-Adaptive Broadcasting** (`backend/app/api/routes/broadcast.py`, `frontend/src/pages/BroadcastControlPage.tsx`): Implemented distinct `BROADCAST_CONTEXT_PROFILES` (`auction` indoor studio/LAN overlays vs `match` outdoor high-contrast sunlight score-bug + cellular/OB fiber network telemetry presets), entitlement-filtered `GET /api/broadcast/capabilities`, and stream-context WebSocket enforcement.
- **Separated Customer Workspaces** (`frontend/src/components/Layout.tsx`): Decoupled `Bidding Studio`, `Player QR Desk`, `Team Desk`, `Match Centre`, and `Broadcast Studio` navigation cleanly by active module entitlement and role.

### Phase E: Brand Standardisation
- **CricPulse Unified Identity** (`frontend/index.html`, `frontend/public/favicon.svg`, `manifest.webmanifest`, `Layout.tsx`, `AdminDashboardPage.tsx`, `SuperAdminUserGuide.tsx`, `backend/app/services/email_service.py`, `scripts/start_local.sh`, `seller_platform/*`): Eliminated legacy `Satuu Bidder Pro` references across visible UI, titles, PWA metadata, emails, scripts, storefront, and tests.

### Phase F & G: Player QR Self-Registration & Desk-Based Team Registration
- **Tokenised Player QR Registration** (`backend/app/models/player.py`, `backend/app/api/routes/players.py`, `alembic/versions/p5d6e7f8a9b0_phases_f_g_qr_reg_and_bidder_passes.py`, `frontend/src/pages/PlayerRegistrationDeskPage.tsx`, `PlayerRegisterPage.tsx`): Added `PlayerRegistrationLink` (secure token, expiry, revocation, max submission cap, custom required fields), duplicate-candidate detection (normalized name + mobile/DOB), non-auto-admitting `pending`/`under_review`/`correction_requested`/`approved`/`rejected`/`withdrawn` workflow, and `/bidding/players` desk UI.
- **Desk-Only Team Registration & Bidder Passes** (`backend/app/models/team.py`, `backend/app/api/routes/teams.py`, `frontend/src/pages/TeamRegistrationDeskPage.tsx`, `TeamRegisterPage.tsx`): Disabled public `/api/teams/register` self-signup (`403` for non-operators), enforced desk approval states (`draft`, `registered`, `approved`, `suspended`, `rejected`), and implemented `TeamBidderPass` hashed activation passes (zero plaintext passwords on printable passes, instant pass revocation disabling bidder access) at `/bidding/teams`.

### Phase H: Projector & Broadcast Visibility Isolation
- **Role-Restricted Controls** (`frontend/src/components/Layout.tsx`, `BroadcastControlPage.tsx`): Restricted `Broadcast Studio` and `Projector` controls strictly to `broadcast_operator`, `super_admin`, `org_admin`, or `broadcast.control`, keeping public `/display/{id}` streams strictly read-only.

### Phase I: Multi-Section Buyers Experience & Isolated Sandbox Demo
- **Public Catalogue & `/buyers` Experience** (`backend/app/api/routes/operations.py`, `frontend/src/pages/BuyersPage.tsx`): Added `GET /api/public/catalogue` and `POST /api/public/sales-inquiry` backing a 10-section `/buyers` discovery page with a strictly client-side `SIMULATED SANDBOX DATA` interactive demo (bid increment, purse recalculation, scorecard tab, broadcast preview, Reset Demo Data).

### Phase J & K: Interface Modes & Independent Seller Theme Customisation
- **Mode Cohesion** (`frontend/src/components/Layout.tsx`, `SettingsPage.tsx`): Refined `simple`, `advanced`, and `professional` presentation without mutating backend entitlements or RBAC.
- **Scoped Seller Portal Theme** (`frontend/src/stores/useSellerThemeStore.ts`, `frontend/src/index.css`, `SellerPortalPage.tsx`): Added Light/Dark/System theme modes, accent presets (`amber`, `sky`, `emerald`, `violet`), and sidebar style options scoped exclusively to `[data-seller-accent]` / `[data-seller-sidebar]` on `/seller`.
