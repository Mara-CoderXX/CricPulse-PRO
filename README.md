# Satuu Bidder Pro — IPL-Inspired Cricket Auction & Live Broadcast System

A production-ready, full-stack **Cricket Auction Management & Live Broadcast Platform** for city-level and district-level cricket tournaments, built with **FastAPI**, **SQLAlchemy**, **Alembic**, **WebSockets**, **React**, **TypeScript**, **Tailwind CSS**, **Framer Motion**, **TanStack Query**, and **Zustand**.

---

## Key Capabilities

- **10-Role RBAC Security** enforced on the backend (`super_admin`, `tournament_admin`, `auctioneer`, `auction_operator`, `team_owner`, `team_bidder`, `player`, `registration_manager`, `broadcast_operator`, `viewer`).
- **Real-Time Authoritative Auction Engine**:
  - Per-tournament concurrency locking + atomic DB transactions + idempotent bid keys (`client_request_id`).
  - Automatic tiered bid increments, countdown timer sync, purse validation (`Remaining Purse = Initial Purse - Total Spent`), squad caps, and duplicate ownership constraints.
  - Full **UNDO** support (reverses active bids or safely refunds/reverts confirmed `SOLD`/`UNSOLD` transactions via immutable `purse_transactions` ledger).
  - Full state recovery (`state.sync`) on browser refresh or WebSocket reconnect.
- **Registration Portals & QR Codes**: Self-service Team & Player registration portals with unique registration codes, locally generated verification QR codes, Admin/Registrar approval workflows, and CSV bulk import/export.
- **Public Projector Display (`/display/1`)**: Full-screen zero-control stadium display with live countdown, recent bid activity, and animated SOLD/UNSOLD celebrations.
- **6 Transparent OBS Studio Overlays**: 16:9 transparent WebSocket browser sources (`/overlay/1/intro`, `live`, `sold`, `unsold`, `team`, `summary`).
- **Offline LAN Ready**: Locally bundled fonts (`@fontsource`), local file uploads, SQLite WAL mode (plus PostgreSQL production support via Docker Compose), and automated DB backup/restore tools.

---

## Project Structure

```text
├── backend/
│   ├── alembic/                  # Database migrations
│   ├── app/
│   │   ├── api/routes/           # REST & WebSocket routers (auth, tournaments, teams, players, auction, reports, system)
│   │   ├── core/                 # Config, DB engine (SQLite WAL / PostgreSQL), JWT & bcrypt security
│   │   ├── models/               # Normalized 22-table SQLAlchemy schema
│   │   ├── schemas/              # Pydantic v2 request/response schemas
│   │   ├── services/             # Auction engine, WebSocket manager, seed data, QR & audit helpers
│   │   └── tests/                # Pytest integration, RBAC, concurrency & WebSocket test suite
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/           # Broadcast UI primitives, avatars, crests, countdown ring, layout
│   │   ├── pages/                # LiveHub, Admin HQ, Auction Operator, Team Portal, Player Portal, Public Display, OBS Overlays
│   │   ├── stores/               # Zustand auth, toast, and auto-reconnecting WebSocket auction store
│   │   └── test/                 # Vitest + React Testing Library tests
│   ├── Dockerfile
│   └── nginx.conf
├── scripts/
│   ├── start_local.sh            # Single-command offline LAN launcher
│   ├── backup_db.sh              # Consistent SQLite online backup
│   └── restore_db.sh             # Safe SQLite restore with pre-restore snapshot
├── docs/
│   ├── OBS_SETUP.md
│   └── LAN_DEPLOYMENT.md
└── docker-compose.yml
```

---

## Quick Start (Development)

### 1. Backend
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** (proxies `/api`, `/ws`, and `/uploads` to `127.0.0.1:8000`).

### Demo Credentials (Auto-Seeded)
Password for all demo accounts: `Cricket@2026`
- `superadmin` (Super Admin)
- `tadmin` (Tournament Admin)
- `auctioneer` (Auctioneer)
- `operator` (Auction Operator)
- `registrar` (Registration Manager)
- `broadcast` (Broadcast Operator)
- `owner_rs` / `bidder_rs` (Royal Strikers Owner & Bidder)
- `bidder_dt` (Deccan Titans Bidder)
- `player1` (Player)

---

## Offline LAN Mode (Single Server)

```bash
./scripts/start_local.sh
```

See [docs/LAN_DEPLOYMENT.md](docs/LAN_DEPLOYMENT.md) and [docs/OBS_SETUP.md](docs/OBS_SETUP.md) for tournament-day setup.

---

## Production Deployment (Docker Compose + PostgreSQL)

```bash
docker compose up --build -d
```

Frontend & Nginx reverse-proxy run on port `80`, Backend on `8000`, and PostgreSQL 16 on an internal persistent volume.

---

## Running Automated Tests

```bash
# Backend tests (auth, RBAC, registrations, auction engine, concurrency, undo, WebSockets)
cd backend && .venv/bin/pytest -v

# Frontend tests & production build
cd frontend && npm test && npm run build
```

---

## Database Backup & Restoration

- **UI**: Admin HQ → **LAN & Backups** → *Create Backup Now* / *Restore*
- **CLI**:
  ```bash
  ./scripts/backup_db.sh
  ./scripts/restore_db.sh backend/backups/manual_backup_YYYYMMDD_HHMMSS.db
  ```
