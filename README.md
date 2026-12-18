# CricPulse Pro — Cricket Tournament Operating System

**CricPulse Pro** is a modular, multi-tenant cricket tournament management SaaS platform supporting local village clubs through commercial leagues and national cricket organisations — running cleanly in single-command offline LAN mode or multi-worker PostgreSQL production deployments.

## Core Architecture
- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2, Alembic migrations, PostgreSQL / SQLite WAL, optional Redis rate limiting, WebSockets, optional FFmpeg broadcast relay.
- **Frontend:** React 18, TypeScript, Tailwind CSS, Zustand, TanStack Query, Framer Motion, Vitest.
- **Commercial Structure:** Four configurable database editions (`Starter`, `League`, `Professional`, `Enterprise`), 19 feature modules with prerequisite dependency checks, standalone add-ons, grandfathered contract limits, custom entitlements, and usage counters.
- **Isolated Seller Control Centre (`/seller`):** Separate `SellerAdmin` accounts, RFC 6238 TOTP MFA + recovery codes, isolated `aud="seller"` JWTs rejecting customer tokens (`401`/`403`), full customer/edition/feature/add-on/limit/global-config/snapshot/audit controls.
- **Customer Experience:**
  - Guided 8-step setup wizard (`/onboarding`) with autosave and resume.
  - Three interface modes (`simple`, `advanced`, `professional`) decoupled cleanly from entitlements & RBAC permissions.
  - Hierarchical settings (`/settings`): Basic Settings, entitlement-gated Advanced Settings, password-unlocked Customer Factory Settings, and Customer Configuration Snapshots (distinct from Database Backups).
  - Live Auction Engine with atomic DB locking, `Decimal` precision, idempotent bids, monotonic sequence numbers, keyboard shortcuts, and explicit Sold/Unsold confirmation guards.
  - Live Match Scoring, Public Tournament Portal (`/tournament/:id`), `BallEvent`-derived Player Analytics (`/analytics`), Sponsorship & Finance (`/operations`), and OBS Overlays.

## Quick Start (Development / Local LAN)
```bash
# Backend
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend
npm install
npm run dev
```

## Running Tests
```bash
# Customer + Seller backend suite
cd backend && .venv/bin/pytest -v

# External Seller Storefront service suite
cd seller_platform/backend && ../../backend/.venv/bin/pytest -v

# Frontend Vitest suite + production build
cd frontend && npm test && npm run build
```

## Documentation Index
- [Architecture Audit](docs/CRICPULSE_ARCHITECTURE_AUDIT.md)
- [Security Audit](docs/CRICPULSE_SECURITY_AUDIT.md)
- [Database Plan](docs/CRICPULSE_DATABASE_PLAN.md)
- [Implementation Roadmap](docs/CRICPULSE_IMPLEMENTATION_ROADMAP.md)
- [Implementation Changelog](docs/IMPLEMENTATION_CHANGELOG.md)
- [Production Readiness Report](docs/PRODUCTION_READINESS_REPORT.md)
- [Seller Control Centre Guide](docs/SELLER_CONTROL_CENTRE_GUIDE.md)
- [Customer Onboarding Guide](docs/CUSTOMER_ONBOARDING_GUIDE.md)
- [Configuration Snapshot Guide](docs/CONFIGURATION_SNAPSHOT_GUIDE.md)
- [Deployment & Recovery Guide](docs/DEPLOYMENT_AND_RECOVERY_GUIDE.md)
