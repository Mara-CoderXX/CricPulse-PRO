# CricPulse Pro — Security Audit (Phase 0 Baseline)

**Audit Date:** 2026-12-18  
**Severity Scale:** Critical / High / Medium / Low  
**Verification Method:** Direct inspection of source files across `backend/`, `seller_platform/`, `frontend/`, `docker-compose.yml`, and `scripts/`.

---

## Summary Matrix

| ID | Category | Severity | File Location | Status |
| :--- | :--- | :--- | :--- | :--- |
| S1 | Production JWT & Compose Secrets | **Critical** | `backend/app/core/config.py:26`, `docker-compose.yml:27-28`, `seller_platform/backend/app/config.py:19,26` | Open |
| S2 | Missing Refresh Token Rotation & Revocation | **Critical** | `backend/app/api/routes/auth.py:78,121,142`, `backend/app/core/security.py:89` | Open |
| S3 | Unauthenticated Auction, Match & Broadcast WebSockets + SSRF | **Critical** | `backend/app/api/routes/auction.py:210`, `matches.py:632`, `broadcast.py:65-127` | Open |
| S4 | Unverified Sandbox Checkout in Seller Platform | **Critical** | `seller_platform/backend/app/main.py:381-390` | Open |
| S5 | Plaintext Password Reset Tokens, No Rate Limit, Token Disclosure | **High** | `backend/app/api/routes/auth.py:166-195`, `models/auth.py:93` | Open |
| S6 | PII & Private Data Exposure on Unauthenticated Public Endpoints | **High** | `teams.py:88,103`, `players.py:62,116`, `main.py:46` | Open |
| S7 | Unrestricted File Uploads & Memory Exhaustion / Path Traversal Risk | **High** | `backend/app/services/utils.py:34-55`, `players.py:344-396`, `main.py:71-78` | Open |
| S8 | Spoofable In-Memory Rate Limiter & CORS Misconfiguration | **High** | `backend/app/api/deps.py:19-33,153-157`, `backend/app/main.py:37-43`, `config.py:31` | Open |
| S9 | Hardcoded Fallback Password on Bidder Nomination | **High** | `backend/app/api/routes/teams.py:380` | Open |
| S10 | Browser `localStorage` JWT Storage without HttpOnly Cookie/CSRF | **Medium** | `frontend/src/stores/useAuthStore.ts:38-42`, `frontend/src/lib/api.ts:11-17` | Open |
| S11 | Production `Base.metadata.create_all()` & Unsafe SQLite Restore | **Medium** | `backend/app/main.py:19`, `system.py:115-140` | Open |
| S12 | Missing Seller MFA, Factory Settings Auth, & Sensitive Audit Hygiene | **High** | `seller_platform/backend/app/main.py:478`, `backend/app/api/routes/system.py` | Open |

---

## Detailed Findings

### S1 — Predictable Default Secrets & Production Demo Seeding
- **Existing implementation:**
  - `backend/app/core/config.py:26` sets `SECRET_KEY: str = "dev-super-secret-key-change-in-production-cricpulse-2026"` and line 40 sets `AUTO_SEED_DEMO: bool = True`.
  - `docker-compose.yml:27-28` sets `SECRET_KEY: ${SECRET_KEY:-cricpulse-prod-change-me-please}` and `AUTO_SEED_DEMO: ${AUTO_SEED_DEMO:-true}`, plus static Postgres password `cricpulse_secret` (lines 8, 26).
  - `seller_platform/backend/app/config.py:19,26` sets fallback `SECRET_KEY` and `DEFAULT_VENDOR_PASSWORD = "Vendor@2026"`; `seller_platform/docker-compose.seller.yml:7-8` repeats fallback secrets.
  - `frontend/src/pages/AuthPages.tsx:110-136` exposes demo usernames and `"Cricket@2026"` unconditionally.
- **Actual file location:** `backend/app/core/config.py:26,40`, `docker-compose.yml:8,26-28`, `seller_platform/backend/app/config.py:19,26`, `frontend/src/pages/AuthPages.tsx:110-136`.
- **Problem or limitation:** Anyone knowing the open-source fallback key can forge valid `super_admin` JWTs in production or log into seeded demo accounts with `Cricket@2026` / `Vendor@2026`.
- **Recommended solution:**
  - Enforce startup validation when `ENVIRONMENT == "production"`: reject known fallback/weak `SECRET_KEY` (< 32 chars or matching default strings) and fail fast.
  - Default `AUTO_SEED_DEMO = False` in production profiles; implement a secure CLI/bootstrap first-time admin & seller creation flow.
  - Remove hardcoded fallback secrets from `docker-compose.yml` (require `.env` or generate installation secrets).
  - Gate demo switcher UI behind explicit `GET /api/system/public-config` (`demo_mode: false` in production).
- **Priority:** Critical.
- **Dependencies:** Phase 1 configuration & deployment updates.
- **Migration implications:** Existing `.env` files in production must define strong `SECRET_KEY`.

---

### S2 — Incomplete Refresh Token Lifecycle (No Endpoint, No Storage, No Rotation/Revocation)
- **Existing implementation:** `create_refresh_token` in `backend/app/core/security.py:89-99` signs a refresh JWT and `auth.py:78,121` returns it in `TokenResponse`, but **no `/api/auth/refresh` route exists**, refresh token JTIs are not stored in `user_sessions`, `logout` (`auth.py:142-158`) only revokes the access token `jti`, and there is no token reuse detection.
- **Actual file location:** `backend/app/core/security.py:89-99`, `backend/app/api/routes/auth.py:76-158`, `backend/app/models/auth.py:74-85`.
- **Problem or limitation:** Refresh tokens are unusable dead data if needed, or if accepted anywhere, cannot be individually revoked or rotated, and `logout` does not terminate long-lived session state.
- **Recommended solution:**
  - Store hashed refresh token / `refresh_jti` + `token_family_id` in `user_sessions` (via Alembic migration).
  - Implement `POST /api/auth/refresh` with strict rotation (issue new access + refresh token, mark previous refresh token used/revoked).
  - Implement **reuse detection**: if a previously rotated refresh token is replayed, immediately revoke the entire token family for that session/user.
  - Update `POST /api/auth/logout` and password change/reset to revoke both access and refresh sessions.
- **Priority:** Critical.
- **Dependencies:** Phase 1 Alembic migration on `user_sessions`.
- **Migration implications:** Add `refresh_jti_hash`, `family_id`, `rotated_at` columns to `user_sessions`.

---

### S3 — Unauthenticated WebSockets & Broadcast FFmpeg SSRF / DoS
- **Existing implementation:**
  - `/ws/auction/{tournament_id}` (`auction.py:210-235`) accepts all connections with zero auth, sends full auction state (including queue and team details), and reads unbounded text frames.
  - `/ws/match/{match_id}` (`matches.py:631-649`) accepts all connections with zero auth and has no message-size/connection cap.
  - `/ws/broadcast/stream` (`broadcast.py:64-137`) accepts **any unauthenticated client** (`await websocket.accept()` at line 67), reads JSON `rtmp_url`, only checks `startswith(("rtmp://", "rtmps://"))` (line 75), and spawns `ffmpeg` writing directly to `rtmp_url` (`asyncio.create_subprocess_exec` at line 107).
- **Actual file location:** `backend/app/api/routes/auction.py:209-235`, `backend/app/api/routes/matches.py:631-649`, `backend/app/api/routes/broadcast.py:64-137`.
- **Problem or limitation:**
  1. **Unauthenticated FFmpeg execution & SSRF:** Any unauthenticated user on the network can trigger arbitrary FFmpeg processes targeting internal hosts (`rtmp://127.0.0.1:...`, `rtmp://169.254.169.254/...`, LAN IPs), exhaust CPU/memory via unlimited concurrent FFmpeg processes, or send unbounded binary chunks.
  2. **Stream key leakage:** Line 127 sends `str(exc)` over WebSocket (and logs could capture command errors containing the RTMP URL + secret stream key).
  3. **Unauthenticated WS state leaks & resource exhaustion:** Operational WS clients aren't distinguished from public display/OBS clients; no connection limits or message size caps exist.
- **Recommended solution:**
  - Require authenticated `broadcast_operator` / `operator` / `super_admin` + `broadcast_studio` entitlement **before** accepting `/ws/broadcast/stream` (via token/cookie handshake + `close(code=4401/4403)`).
  - Validate RTMP destination hostname via DNS resolution against private/loopback/link-local/reserved IP ranges (block SSRF unless explicitly permitted in LAN/dev profile via explicit allowlist), restrict protocol strictly to `rtmp`/`rtmps`, cap concurrent FFmpeg processes, enforce per-chunk and total stream duration/rate limits, sanitize exceptions/logs so stream keys are never echoed, and ensure process termination cleanup (`kill` + `wait`) on disconnect/timeout.
  - Authenticate `/ws/auction/{tournament_id}` and `/ws/match/{match_id}` before `accept()`, checking organisation/tournament membership and entitlement, while providing explicit read-only sanitized public display/OBS stream tokens or public-approved tournament flags that strip sensitive internal data.
  - Add per-IP/per-room connection limits, max frame size checks, and safe heartbeat timeouts.
- **Priority:** Critical.
- **Dependencies:** Phase 1 WS auth & Phase 2 entitlement checks (with feature gate defaulted open when no org restriction or phased cleanly).
- **Migration implications:** Optional `public_display_enabled` / `public_display_token` on tournaments if scoped public displays are enabled.

---

### S4 — Unverified Sandbox Checkout Bypass in `seller_platform`
- **Existing implementation:** `seller_platform/backend/app/main.py:381-390` only verifies Razorpay HMAC signature `if rzp_secret:`. When `razorpay_key_secret` is empty, anyone can `POST /api/checkout/verify` with `razorpay_signature: "sandbox"` and obtain a valid commercial `IssuedLicense`.
- **Actual file location:** `seller_platform/backend/app/main.py:381-390`.
- **Problem or limitation:** If deployed before configuring Razorpay keys, unauthenticated attackers can issue unlimited enterprise licenses for free.
- **Recommended solution:** Gate sandbox checkout strictly to `ENVIRONMENT == "development"` / explicit `ALLOW_SANDBOX_CHECKOUT=true` flag, and fail closed (`503` / `400`) in production when payment provider is not configured (or route manual invoicing solely through authenticated seller administration).
- **Priority:** Critical.
- **Dependencies:** Phase 1 & Phase 3 seller controls.
- **Migration implications:** None.

---

### S5 — Password Reset Token Plaintext Storage, Unthrottled Endpoint & Token Exposure
- **Existing implementation:**
  - `auth.py:166-184`: `POST /api/auth/password-reset/request` has **no rate limit**, stores `token_str` in plaintext in `password_reset_tokens.token`, and returns `"reset_token": token_str` whenever `settings.ENVIRONMENT != "production"`.
- **Actual file location:** `backend/app/api/routes/auth.py:166-214`, `backend/app/models/auth.py:88-96`.
- **Problem or limitation:** Database read/backup exposure leaks active password-reset tokens; lack of rate limit allows email/DB flooding; `test` / `staging` environments with `ENVIRONMENT=development` or `staging` expose reset tokens in HTTP responses to any unauthenticated caller (full account takeover!).
- **Recommended solution:**
  - Hash reset tokens with SHA-256 (or HMAC-SHA256) before storing in `password_reset_tokens.token`.
  - Apply rate limiting on both `/password-reset/request` and `/password-reset/confirm`.
  - Never return `reset_token` in HTTP responses by default; only return in explicit local offline/test mode when `ALLOW_OFFLINE_RESET_TOKEN_RESPONSE=true` (or deliver via configured email / admin-assisted reset in LAN mode).
  - Return uniform generic response regardless of account existence (prevent enumeration).
- **Priority:** High.
- **Dependencies:** Phase 1 auth hardening.
- **Migration implications:** Update `password_reset_tokens.token` storage (invalidate any pending unhashed tokens on migration).

---

### S6 — PII Exposure on Unauthenticated Public Endpoints & `/uploads`
- **Existing implementation:**
  - `GET /api/teams` (`teams.py:88`) and `GET /api/teams/{team_id}` (`teams.py:103`) are completely unauthenticated and return `owner_email`, `owner_phone`, `representative_phone`, `bidders[].email`, `bidders[].phone`, and `purse_transactions`.
  - `GET /api/players` (`players.py:62`) and `GET /api/players/{player_id}` (`players.py:116`) are unauthenticated and return `email` and `mobile` of every player.
  - `GET /api/reports/{tournament_id}/summary` (`reports.py:17`) is unauthenticated.
  - `app.mount("/uploads", StaticFiles(...))` (`main.py:46`) exposes `uploads/docs/` publicly without authentication.
- **Actual file location:** `backend/app/api/routes/teams.py:26-127`, `backend/app/api/routes/players.py:22-121`, `backend/app/api/routes/reports.py:17`, `backend/app/main.py:46`.
- **Problem or limitation:** Any anonymous visitor can harvest personal phone numbers, email addresses, financial ledgers, and private documents across organisations.
- **Recommended solution:**
  - Separate public tournament projection serializers (no email, phone, private docs, or internal ledger) from authenticated tenant-scoped operational endpoints.
  - Protect `/api/reports/*` and operational `/api/teams`, `/api/players` endpoints with authentication + tenant isolation; serve private documents (`uploads/docs/`) through an authenticated tenant-checked download route instead of raw public `StaticFiles`.
- **Priority:** High.
- **Dependencies:** Phase 1 & Phase 2 tenant isolation.
- **Migration implications:** Move private documents out of public static route or gate `/uploads/docs/`.

---

### S7 — Unsafe File Upload Validation, Unbounded Read & Path Traversal Risk
- **Existing implementation:**
  - `save_uploaded_file` (`utils.py:34-55`) checks only `Path(file.filename).suffix.lower()`, reads the entire file (`await file.read()`) into RAM before checking `MAX_UPLOAD_SIZE_BYTES`, and does not inspect magic bytes/MIME or verify image/PDF validity.
  - `import_players_csv` (`players.py:355`) reads the entire uploaded CSV into memory without size limits or CSV formula-injection protection.
  - `serve_spa` (`main.py:75-77`) resolves `FRONTEND_DIST / full_path` without verifying `.resolve().is_relative_to(FRONTEND_DIST.resolve())`.
  - `restore_backup` (`system.py:122`) should verify `backup_file.parent == settings.BACKUP_DIR.resolve()` to rule out symlink traversal.
- **Actual file location:** `backend/app/services/utils.py:34-55`, `backend/app/api/routes/players.py:344-396`, `backend/app/main.py:71-78`, `backend/app/api/routes/system.py:115-140`.
- **Problem or limitation:** Crafted payloads disguised with `.png`/`.pdf` extensions can be uploaded; large multipart uploads can OOM the server before rejection; unguarded path joins risk traversal.
- **Recommended solution:**
  - Stream upload in bounded chunks (`64 KB`), abort immediately with `413` once `MAX_UPLOAD_SIZE_BYTES` is exceeded.
  - Validate magic bytes + Pillow image verification (`Image.open().verify()`) for images and `%PDF-` signature for PDFs; enforce MIME consistency; strip EXIF metadata on re-saved images where appropriate; generate UUID filenames.
  - Enforce `resolved.is_relative_to(base.resolve())` on SPA static serving and backup restore; cap CSV import size and sanitize cells starting with `=`, `+`, `-`, `@` on CSV export.
- **Priority:** High.
- **Dependencies:** Phase 1 upload & file hardening.
- **Migration implications:** None.

---

### S8 — Spoofable Rate Limiting, Memory Growth & Insecure CORS
- **Existing implementation:**
  - `check_rate_limit` (`deps.py:22-33`) uses an in-process dictionary `_rate_buckets` (bypassed across workers, never evicts stale keys).
  - `get_client_ip` (`deps.py:153-157`) unconditionally trusts `X-Forwarded-For`, allowing trivial IP spoofing to bypass login/register rate limits.
  - `main.py:37-43` pairs `allow_origins=["*"]` (`config.py:31`) with `allow_credentials=True`.
- **Actual file location:** `backend/app/api/deps.py:18-34,153-157`, `backend/app/main.py:37-43`, `backend/app/core/config.py:31`.
- **Problem or limitation:** Rate limits can be bypassed with `X-Forwarded-For: 1.2.3.4` or across workers; `CORS_ORIGINS=["*"]` with `allow_credentials=True` breaks cookie-based auth and weakens browser origin isolation.
- **Recommended solution:**
  - Only trust `X-Forwarded-For` when the immediate peer IP is in `TRUSTED_PROXIES`.
  - Implement a `RateLimiter` abstraction supporting Redis sliding-window counters when `REDIS_URL` is configured, and TTL-pruned in-memory buckets for offline LAN/single-worker mode.
  - Configure explicit `CORS_ORIGINS` in production (never `*` with `allow_credentials=True`).
- **Priority:** High.
- **Dependencies:** Phase 1 infrastructure.
- **Migration implications:** Env var `TRUSTED_PROXIES` and `CORS_ORIGINS` documented in deployment guide.

---

### S9 — Hardcoded Default Password on Bidder Nomination
- **Existing implementation:** `backend/app/api/routes/teams.py:380` creates new `User` accounts with `hashed_password=hash_password(payload.password or "Bidder@2026")` if `payload.password` is omitted.
- **Actual file location:** `backend/app/api/routes/teams.py:380`.
- **Problem or limitation:** Predictable default password `"Bidder@2026"` allows unauthorized takeover of nominated bidder accounts.
- **Recommended solution:** Require an explicit strong password or generate a cryptographically random one-time onboarding/reset token (`secrets.token_urlsafe(24)`) and send/display an activation link.
- **Priority:** High.
- **Dependencies:** Phase 1 auth fixes.
- **Migration implications:** None.

---

### S10 — Browser Token Storage (`localStorage`) vs HttpOnly Cookies & CSRF
- **Existing implementation:** `useAuthStore.ts:39-40` stores `cricpulse_token` in `localStorage`, and `api.ts:37-39` sends `Authorization: Bearer <token>`.
- **Actual file location:** `frontend/src/stores/useAuthStore.ts:38-42`, `frontend/src/lib/api.ts:11-42`.
- **Problem or limitation:** `localStorage` tokens are accessible to any XSS script.
- **Recommended solution:** Support HttpOnly, `SameSite=Lax` (or `Strict`), `Secure` (on HTTPS) cookies for browser login + refresh + CSRF double-submit token header (`X-CSRF-Token`) for state-mutating cookie-authenticated requests, while retaining `Authorization: Bearer` support for API clients and automated tests.
- **Priority:** Medium–High.
- **Dependencies:** Phase 1 auth & frontend API client update.
- **Migration implications:** Configure `COOKIE_SECURE` to auto-adapt to HTTP LAN vs HTTPS production so offline LAN browsers over `http://<LAN_IP>` still function!

---

### S11 — Startup `create_all()` & Unsafe SQLite Restore
- **Existing implementation:** `main.py:19` and `seller_platform/backend/app/main.py:185` call `Base.metadata.create_all(bind=engine)` on every startup. `system.py:131` calls `engine.dispose()` mid-process during restore.
- **Actual file location:** `backend/app/main.py:19`, `seller_platform/backend/app/main.py:185`, `backend/app/api/routes/system.py:115-140`.
- **Problem or limitation:** `create_all()` bypasses Alembic migration version checks in production and masks schema drift. Mid-flight `restore_backup` can leave active DB connections inconsistent.
- **Recommended solution:** Rely on `alembic upgrade head` in production (only run `create_all()` when explicitly in dev/test mode or `RUN_CREATE_ALL=true`), and guard SQLite restore with maintenance/lock + proper path verification + PostgreSQL `pg_dump` guidance.
- **Priority:** Medium.
- **Dependencies:** Phase 1 migration safety.
- **Migration implications:** Ensure all models are covered by Alembic revisions.

---

### S12 — Missing Seller MFA, Factory Settings Security & Sensitive Audit Log Hygiene
- **Existing implementation:** Seller login (`seller_platform/backend/app/main.py:478`) uses username/password only (no MFA, no rate limit, no lockout, no audit log). Customer factory settings do not exist yet.
- **Actual file location:** `seller_platform/backend/app/main.py:478-498`, `backend/app/api/routes/system.py`.
- **Problem or limitation:** Seller control centre and destructive factory operations require strong MFA (TOTP), recent-auth ("sudo mode") re-verification, rate limiting, and audit trails that scrub secrets/tokens/passwords.
- **Recommended solution:** Implement TOTP MFA + recovery codes for `/seller` accounts, re-authentication challenge + explicit confirmation for customer/platform factory settings, and central audit log sanitizer stripping `password`, `secret`, `token`, `key`, `hash`, `rtmp_url` credentials.
- **Priority:** High.
- **Dependencies:** Phase 3 (Seller Control Centre) and Phase 4 (Factory Settings).
- **Migration implications:** New `seller_admins`, `seller_sessions`, `factory_reset_logs` / `audit_logs` fields.
