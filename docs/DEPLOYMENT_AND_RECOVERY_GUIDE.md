# CricPulse Pro — Deployment, Migration & Recovery Guide

## 1. Deployment Profiles

### A. Development Profile
- Uses SQLite WAL (`sqlite:///./cricpulse.db`) or local PostgreSQL.
- `ENVIRONMENT=development`, `AUTO_SEED_DEMO=True`, `RUN_CREATE_ALL=True`.
- Seeds demo accounts (`superadmin`, `operator`, `team`, `player`, `seller` with MFA disabled for quick dev access) and exposes the non-production demo quick-switcher on `/login`.

### B. Offline / LAN Tournament Profile
- Runs cleanly as a single FastAPI + built static Vite SPA (`scripts/start_local.sh`) with **zero external Redis or cloud dependencies**.
- Uses SQLite WAL + local in-process WebSocket rooms (`ws_manager.py`) and local `RateLimiter` fallback.
- Set `ENVIRONMENT=lan` (or keep `production` with a real generated `SECRET_KEY`, `AUTO_SEED_DEMO=False`, and bootstrap real customer/seller admins via CLI).

### C. Production Profile (Docker / Cloud / Multi-Worker)
- Set `ENVIRONMENT=production`.
- **Mandatory Startup Security Validation** (`app/core/config.py`): Application startup fails fast (`RuntimeError`) if `SECRET_KEY` is missing, shorter than 32 chars, or matches known fallback values, OR if `AUTO_SEED_DEMO=True` in production.
- Set `RUN_CREATE_ALL=False` and run Alembic migrations explicitly prior to server boot:
  ```bash
  cd backend && .venv/bin/alembic upgrade head
  ```
- Optional Multi-Worker Coordination: Set `REDIS_URL=redis://...` for shared rate-limit tracking across workers (if omitted, falls back cleanly to in-process rate limiting).
- Set `COOKIE_SECURE=True` behind TLS/HTTPS reverse proxy (`nginx.conf`) and configure `TRUSTED_PROXIES` for accurate client IP resolution.

## 2. Environment Variables
| Variable | Purpose | Production Requirement |
| --- | --- | --- |
| `ENVIRONMENT` | `development`, `lan`, or `production` | `production` |
| `SECRET_KEY` | JWT HMAC signing key | Strong 32+ char random string (`openssl rand -hex 32`) |
| `DATABASE_URL` | SQLAlchemy DB URI | `postgresql+psycopg2://...` recommended |
| `AUTO_SEED_DEMO` | Seed demo fixture accounts | `False` (startup aborts if `True` in prod) |
| `RUN_CREATE_ALL` | Run `Base.metadata.create_all` | `False` (use Alembic) |
| `CORS_ORIGINS` | Allowed frontend origins | Explicit domain list |
| `COOKIE_SECURE` | `Secure` attribute on auth cookies | `True` over HTTPS |
| `TRUSTED_PROXIES` | Proxy IPs trusted for `X-Forwarded-For` | Proxy/LB IP(s) |
| `REDIS_URL` | Shared rate-limiter store (optional) | Set for multi-worker deployments |
| `ALLOW_PRIVATE_RTMP_TARGETS` | Allow RFC1918 RTMP relay targets on LAN | `False` on public internet |
| `LICENSE_SERVER_URL` | External Seller Storefront license verifier | Optional (`http://localhost:8010`) |

## 3. First-Time Production Bootstrap (No Demo Seed)
1. Apply database migrations:
   `alembic upgrade head`
2. Create initial Seller Control Centre admin (then enable TOTP MFA on `/seller` immediately):
   `python -c "from app.core.database import SessionLocal; from app.services.bootstrap_seller import create_seller_admin; db=SessionLocal(); create_seller_admin(db, 'seller@domain.com', 'seller_owner', 'Owner Name', 'UniqueStrongPass!23')"`
3. Create first Customer Organisation & Admin (or create from `/seller` UI after login):
   Use `create_customer_org_admin(...)` in `app/services/bootstrap_seller.py`.

## 4. Database Backup & Recovery
- **Database Backup (Operational Data):**
  - SQLite LAN: `scripts/backup_db.sh` (hot online SQLite `.backup`) or Postgres `pg_dump`.
  - Restore DB: `scripts/restore_db.sh <backup_file>` (after taking a pre-restore DB backup!).
- **Configuration Recovery:**
  - Use **Configuration Snapshots** (`/settings` or `/seller`) for non-destructive rollback of settings, branding, and tournament rules; every restore captures an automatic pre-restore snapshot first.

## 5. Secret Rotation
1. Rotate `SECRET_KEY` via your secrets manager / `.env` and restart backend workers (all existing JWT sessions and refresh families are invalidated cleanly, forcing fresh logins).
2. Store third-party mail credentials (`RESEND_API_KEY`) only in environment configuration or encrypted/ops-restricted config — never export them into Configuration Snapshots.
