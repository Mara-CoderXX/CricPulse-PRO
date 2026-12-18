# CricPulse — Product Refinement, Navigation, Packaging & Experience Audit

Prepared from direct source inspection prior to implementing **Phases A–L**.

---

## 1. Seller Control Centre — Commercial Structure & Navigation Audit

### Findings
1. **Crowded & Overlapping Commercial Tabs**
   - **Location:** [`frontend/src/pages/SellerPortalPage.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/pages/SellerPortalPage.tsx#L325-L632)
   - **Existing Implementation:** `navItems` renders 10 top-level tabs (`overview`, `customers`, `editions`, `features`, `addons`, `entitlements`, `limits`, `subscriptions`, `global_config`, `audit`), while inside `customers`, subscription changes, limit overrides, add-ons, and custom entitlements are edited together in a single sprawling inspector card without a Subscription Change Preview showing resulting entitlements and limits prior to confirmation. Several tabs (`entitlements`, `limits`, `subscriptions`) are conceptually overlapping views over customer records rather than a single authoritative commercial workflow.
   - **Root Architectural Cause:** Subscription agreement (edition/billing/dates/status), derived effective entitlements (computed view + custom overrides/add-ons), and resource limits/consumption (`UsageCounter` + configured cap + `%` remaining) lack distinct domain views inside both the Seller global commercial nav and Customer Detail 5-tab workspace (`Overview`, `Subscription`, `Entitlements`, `Usage`, `Activity`).
2. **Navigation Overflow, Button Clustering & Missing Seller Theme**
   - **Location:** [`frontend/src/pages/SellerPortalPage.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/pages/SellerPortalPage.tsx#L339-L378)
   - **Existing Implementation:** Uses a flat `230px` left button column with zero collapsible groups, no mobile drawer toggle, no breadcrumbs, no contextual three-dot action menus (all actions placed inline), and no Seller theme customisation (`Light` / `Dark` / `System`, accent color, sidebar style persisted separately from customer themes).

---

## 2. Independent Commercial Packaging (Bidding vs Broadcasting vs Match Management)

### Findings
1. **Starter Edition Forces Coupling of Auction + Matches**
   - **Location:** [`backend/app/services/feature_registry.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/services/feature_registry.py#L162-L195)
   - **Existing Implementation:** `starter` bundles both `auction_engine` and `live_scoring` together; `league` bundles `advanced_auction` + `advanced_scoring` + `commentary` + `player_analytics`. There are no commercial package presets for **Bidding Only**, **Bidding + Broadcasting**, or **Match Management Only**.
2. **Route & Entitlement Dependencies Need Clean Separation**
   - **Locations:** [`backend/app/api/routes/teams.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/api/routes/teams.py), [`backend/app/api/routes/players.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/api/routes/players.py), [`backend/app/api/routes/auction.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/api/routes/auction.py), [`backend/app/api/routes/matches.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/api/routes/matches.py), [`backend/app/api/routes/broadcast.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/api/routes/broadcast.py)
   - **Existing Implementation:**
     - `auction.py` gates on `auction_engine`, and `matches.py` gates on `live_scoring` (verified: independent feature keys exist!). However:
     - `teams.py` and `players.py` are not distinctly decoupled across Bidding-only vs Match-only workflows (a Match-only customer needs teams & players without auction/bidder requirements).
     - `BroadcastControlPage.tsx` (`frontend/src/pages/BroadcastControlPage.tsx#L26`) connects exclusively to `useAuctionStore` (Auction graphics) and does not adapt cleanly when a customer has **Match Management + Broadcasting** without Bidding, nor expose separate Match Graphics / Stream Config / Broadcast History tabs.
   - **Architectural Requirement:** Keep Bidding (`auction_engine`, `player_registration`, `team_management`), Broadcasting (`broadcast_studio`, `obs_integration`), and Match Management (`live_scoring`, `advanced_scoring`, `commentary`, `player_analytics`) cleanly decoupled in backend entitlement checks, initial commercial package definitions in `feature_registry.py` (configurable from Seller Control Centre, not hardcoded in routes/UI), and customer navigation workspaces.
   - **Context & Environment-Adaptive Broadcasting Setup (Phase C & D):**
     - Auction broadcasting (indoor hall/stage, bid ticker, purse bar, sold/unsold stinger, desk mic, studio lighting/backdrop compositor) and Match broadcasting (outdoor cricket ground/pitch, sunlight-contrast broadcast score bug, batsman/bowler/over strip, 4/6/wicket stingers, adaptive 720p/1080p bitrate for stadium/cellular uplinks vs OB van, wind/crowd noise audio profile) must run as **two adaptive broadcast contexts** inside Broadcast Studio, automatically showing only entitled contexts and recommending resolution/bitrate/contrast presets from the selected environment (`indoor_studio`, `outdoor_daylight`, `outdoor_floodlight`, `offline_lan`) and live network conditions (`navigator.connection`).

---

## 3. Customer Workspaces, Navigation Modes & Projector Access

### Findings
1. **Merged Operations & Combined Navigation**
   - **Locations:** [`frontend/src/components/Layout.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/components/Layout.tsx#L61-L132), [`frontend/src/pages/AdminDashboardPage.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/pages/AdminDashboardPage.tsx)
   - **Existing Implementation:** `Layout.tsx` shows a flat horizontal nav mixing `Operations HQ`, `Auction Centre`, `Match Centre`, `Analytics`, `Broadcast Studio`, `Public Page`, and `Projector` — and still suffers from horizontal crowding at `xl` widths and below. Dedicated **Bidding Workspace**, **Match Management Workspace**, and **Broadcast Workspace** groups do not exist yet, nor are modules filtered cleanly when a customer purchases Bidding without Matches or Matches without Bidding.
2. **Projector Visibility Exposure**
   - **Location:** [`frontend/src/components/Layout.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/components/Layout.tsx#L121-L125)
   - **Existing Implementation:** `navItems` exposes `{ to: "/display/1", label: "Projector", show: interfaceMode !== "simple" }` to **all users** regardless of role (including `team`, `player`, `scorer`, `viewer`).
   - **Required Change:** Restrict operational projector/broadcast navigation & controls to `broadcast_operator` and authorised `super_admin` / `org_admin` (with explicit broadcast permission), while preserving public read-only `/display/:tournamentId` and `/overlay/:tournamentId/*` viewing without exposing any operational controls.

---

## 4. Branding Regression Audit ("Satuu Bidder Pro" -> "CricPulse")

### Verified Locations Containing Legacy Branding
Direct grep across the workspace located active legacy branding in:
- [`frontend/index.html`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/index.html#L6): `<title>Satuu Bidder Pro · IPL-Grade Cricket Auction & Broadcast System</title>`
- [`frontend/src/pages/AdminDashboardPage.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/pages/AdminDashboardPage.tsx#L839): email placeholder
- [`frontend/src/pages/BroadcastControlPage.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/pages/BroadcastControlPage.tsx#L529): downloaded filename `Satuu_Bidder_Pro_Broadcast_...webm`
- [`frontend/src/components/SuperAdminUserGuide.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/components/SuperAdminUserGuide.tsx#L105): install copy
- [`frontend/src/test/App.test.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/test/App.test.tsx#L34): test suite description
- [`backend/app/services/email_service.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/services/email_service.py#L114-L125): license email subject/header
- [`seller_platform/backend/app/config.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/seller_platform/backend/app/config.py#L34), [`seller_platform/backend/app/main.py`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/seller_platform/backend/app/main.py#L91-L594), [`seller_platform/frontend/index.html`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/seller_platform/frontend/index.html#L6), [`seller_platform/frontend/src/pages/StorefrontPage.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/seller_platform/frontend/src/pages/StorefrontPage.tsx#L95-L146)
- [`scripts/start_local.sh`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/scripts/start_local.sh#L6-L32)
- Missing favicon & PWA manifest metadata (`frontend/public/manifest.webmanifest` / favicon SVG) aligned to **CricPulse — Cricket Tournament Management Platform**.

---

## 5. Player QR Self-Registration vs Team Desk Registration & Bidder Passes

### Findings
1. **Player Self-Registration (`players.py` & `PlayerRegisterPage.tsx`)**
   - Currently exposes an open public form at `/register/player` bound directly to raw numeric `tournament_id`.
   - **Missing:** Dedicated **Player Registration Desk** inside Bidding Workspace; cryptographically random **Registration Links / QR Tokens** (`player_registration_links` table) supporting organisation + tournament binding, expiry timestamps, manual revocation, max submission caps, rate limiting/anti-spam, required-field configuration, `under_review` / `correction_requested` / `withdrawn` lifecycle states, duplicate-candidate flagging (never auto-merging or assuming identical names are duplicates), and guaranteed isolation preventing self-registered players from entering active auction queues before explicit auctioneer/registration-manager approval.
2. **Team Registration (`teams.py` & `TeamRegisterPage.tsx`)**
   - **Regression against requirement:** [`TeamRegisterPage.tsx`](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/frontend/src/pages/TeamRegisterPage.tsx) and `Layout.tsx` ("Register Team") expose public self-registration for teams! Section 8 explicitly requires teams to be registered **at the tournament registration desk** (no public QR self-registration for teams).
   - **Missing:** Dedicated **Team Registration Desk** for auctioneers/registration managers, lifecycle statuses (`draft`, `registered`, `approved`, `suspended`, `rejected`), and secure **Team Bidder Passes** (`team_bidder_passes` table): unique pass identifier + bidder number, time-limited single-use activation/invite token (never embedding plaintext passwords or permanent tokens in printable passes!), printable/downloadable pass view, regenerate pass, revoke pass, and bidder reassignment.

---

## 6. Buyers Experience & Interactive Public Demo

### Findings
- **Missing Route `/buyers`:** No public buyers discovery experience exists in the main application (`frontend/src/App.tsx`).
- **Required Capabilities:** Full 10-section responsive `/buyers` experience backed by live read-only public catalogue data (`/api/public/catalogue` reflecting active seller-configured packages, features, and prices — never hardcoded) PLUS a completely isolated **Interactive Live Demo** sandbox (simulated bid, purse update, player profile, scorecard, and sample broadcast graphics — isolated via frontend/session demo state and zero mutation of real customer databases, with instant safe reset).

---

## 7. Phased Implementation Plan (Phases A → L)

All changes will proceed sequentially one phase at a time with tests, responsive verification, and rollback-safe Alembic migrations:

| Phase | Scope | Primary Files Affected |
| --- | --- | --- |
| **Phase A** | Seller Navigation & Layout Redesign (collapsible grouped sidebar, breadcrumbs, mobile drawer, 3-dot action menus, button hierarchy, zero overflow) | `frontend/src/pages/SellerPortalPage.tsx` |
| **Phase B** | Separate Subscriptions, Entitlements & Usage Limits + 5-tab Customer Detail + pre-confirm change preview | `backend/app/api/routes/seller.py`, `backend/app/services/entitlements.py`, `frontend/src/pages/SellerPortalPage.tsx` |
| **Phase C** | Independent Commercial Modules & Packages (Bidding Only, Bidding + Broadcast, Match Only, Combined, Custom) configurable in Seller portal & isolated backend route enforcement | `backend/app/services/feature_registry.py`, `backend/app/api/routes/teams.py`, `players.py`, `auction.py`, `matches.py`, `broadcast.py` |
| **Phase D** | Separate Customer Workspaces (Bidding Workspace, Match Management Workspace, Broadcast Workspace connecting to Bidding or Matches) & consolidated Admin screens | `frontend/src/components/Layout.tsx`, `frontend/src/pages/BroadcastControlPage.tsx`, `frontend/src/App.tsx`, workspace pages |
| **Phase E** | Global Branding Cleanup (`Satuu Bidder Pro` → `CricPulse` / `CricPulse — Cricket Tournament Management Platform`, favicon & PWA manifest) | `frontend/index.html`, `frontend/public/*`, `email_service.py`, `BroadcastControlPage.tsx`, `AdminDashboardPage.tsx`, `seller_platform/*`, `scripts/start_local.sh` |
| **Phase F** | Tokenised Player QR Self-Registration + Player Registration Desk + Duplicate Review + Approval Lifecycle | New Alembic migration, `models/player.py`, `routes/players.py`, `PlayerRegisterPage.tsx`, Registration Desk UI |
| **Phase G** | Desk-Based Team Registration (remove public team self-reg) + Team Bidder Passes (print, revoke, regenerate, activation invite) | `models/team.py`, `routes/teams.py`, `TeamRegisterPage.tsx`, `App.tsx`, Team Desk UI |
| **Phase H** | Projector Access & Role Visibility (strictly gate operational controls to Broadcast Operator / Super Admin / Org Admin with broadcast perm; separate public display) | `Layout.tsx`, `App.tsx`, `PublicDisplayPage.tsx`, `backend/app/api/routes/broadcast.py`, `auction.py` |
| **Phase I** | Complete `/buyers` Product Discovery Page & Isolated Interactive Live Demo | `backend/app/api/routes/operations.py` (or `public_catalogue`), `frontend/src/pages/BuyersPage.tsx`, `App.tsx`, `Layout.tsx` |
| **Phase J** | Intentional Refinement of Simple, Advanced & Professional Interface Modes | `Layout.tsx`, `SettingsPage.tsx`, `LiveHubPage.tsx`, `AdminDashboardPage.tsx` |
| **Phase K** | Independent Seller Control Centre Theme Customisation (`light`/`dark`/`system`, accent color, sidebar style persisted separately from customer/org branding) | `SellerPortalPage.tsx`, `backend/app/api/routes/seller.py` (optional preference persistence) |
| **Phase L** | End-to-End 20-Scenario Security & Packaging Verification, Responsive Check & Final Documentation | Backend & Frontend test suites + updated docs |
