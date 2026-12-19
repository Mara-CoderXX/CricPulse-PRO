# CricPulse Pro — Peak Load & Failure Stress Test Report

**Test Date:** 2026-12-19  
**Target Runtime:** Isolated single-worker `uvicorn app.main:app` (`ENVIRONMENT=production`, `AUTO_SEED_DEMO=false`, `RUN_CREATE_ALL=false`) backed by SQLite WAL on `127.0.0.1:8099` (matching default LAN/single-node `.env` configuration).  
**Idle Server Memory (RSS):** `95.31 MB`  
**Final Server Memory (RSS):** `148.66 MB` (at 250 active WebSockets + post-stress state)

---

## Executive Summary

| Subsystem / Endpoint | Safe Peak Throughput | Breaking / Saturation Point | Failure Mode Observed |
|---|---|---|---|
| **HTTP State Read** (`GET /api/auction/1/state`) | `147.92 RPS` (`conc=5`, `p95=49.09 ms`) / `91.09 RPS` (`conc=10`, `p95=140.54 ms`) | **`conc=15`** (`77.33%` failure, `p95=5,006.59 ms`) | `sqlalchemy.exc.TimeoutError: QueuePool limit of size 5 overflow 10 reached` (`30s` wait) cascading into `ReadTimeout`s |
| **HTTP Catalogue Read** (`GET /api/public/catalogue`) | `160.99 RPS` (`conc=5`, `p95=57.4 ms`) → `51.65 RPS` (`conc=25`, `p95=587.53 ms`) | Not broken up to `conc=25` (isolated run) | Linear latency climb as SQLite/ORM pool saturates |
| **Auth Login (Single IP)** (`POST /api/auth/login`) | `30` logins/min/IP (`28.62 RPS`, `p95=254.95 ms`) | **31st request within 60s** (`10/40` rejected) | Intentional `HTTP 429` (`RATE_LIMIT_LOGIN_PER_MIN=30`) |
| **Auth Login (Multi-IP Bcrypt CPU)** | `~39.4 RPS` (`conc=15`, `p95=429.66 ms`) | **`conc=50–120`** (`p95=1,474 ms → 6,978 ms`) | Bcrypt CPU saturation caps throughput at `~38–39 RPS`; tail latency exceeds `6.9s` at `conc=120` |
| **Live Bid Contention** (`POST /api/auction/1/bid`) | `99.76 RPS` (`conc=5`, `p95=74.06 ms`, `0%` errors) | **`conc=30+`** (`429` rate limit + `400` purse/lead guards) | Intentional `429` (`RATE_LIMIT_BID_PER_SEC=10`) & `400` rules; **zero `500`s**, `purse_math_consistent: true` |
| **WebSocket Fan-Out** (`/ws/public/auction/1`) | **`250` concurrent clients** (`bcast_p95=26.42 ms`, `143.8 MB` RSS) | **`251+` connections** (`target=320`: `250` active, `70` rejected) | Hard room cap `MAX_WS_CONNECTIONS_PER_ROOM=250` rejects excess pre-accept (`1013`) cleanly |

---

## Detailed Phase Results

### Phase 1A — Live Auction State Reads (`GET /api/auction/1/state`)
Run against an active live auction (with `_countdown_loop` ticking every `1.0s`).

| Concurrency | Requests | RPS | `p50` (ms) | `p95` (ms) | `p99` (ms) | Error Rate | Status Breakdown | RSS (MB) |
|---:|---:|---:|---:|---:|---:|---:|---|---:|
| 5 | 50 | `147.92` | `32.17` | `49.09` | `59.35` | `0.0%` | `200: 50` | `103.77` |
| 10 | 100 | `91.09` | `110.99` | `140.54` | `154.81` | `0.0%` | `200: 100` | `108.83` |
| **15** | **150** | **`3.71`** | **`5003.19`** | **`5006.59`** | **`5007.59`** | **`77.33%`** | `200: 34`, `ReadTimeout: 116` | `112.05` |

- **Critical Failure Discovery (`uvicorn_loadtest.log`):**
  ```
  sqlalchemy.exc.TimeoutError: QueuePool limit of size 5 overflow 10 reached, connection timed out, timeout 30.00
  ```
- **Why It Broke at `conc=15`:**
  1. [database.py](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/core/database.py#L10-L18) configures `pool_size=20, max_overflow=20` only for PostgreSQL (`else:` branch), leaving SQLite on SQLAlchemy's default `QueuePool(pool_size=5, max_overflow=10)` (**15 max connections total**).
  2. Each `GET /api/auction/1/state` invokes [build_auction_state()](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/services/auction_engine.py#L114-L320), which executes ~15+ sequential synchronous ORM queries without eager joins, keeping a pool connection checked out across the entire request.
  3. At `conc=15` alongside `_countdown_loop` writing every `1s`, requests wait on `QueuePool` for `30s`, causing client `5s` `ReadTimeout`s and **30s cascading threadpool starvation** across unrelated routes until queued waiters drain.
  *(In an earlier un-throttled ramp at `conc=25` and `conc=50` with `10s` client timeout, error rates hit `70.4%` (`154 ReadTimeout`, `22 ConnectError`) and `100.0%` (`500 ReadTimeout`), respectively.)*

---

### Phase 1B — Public Catalogue Reads (`GET /api/public/catalogue`, Clean Isolated Server)
Tested on a fresh isolated server without prior pool exhaustion:

| Concurrency | Requests | RPS | `p50` (ms) | `p95` (ms) | `p99` (ms) | Error Rate | Status Breakdown | RSS (MB) |
|---:|---:|---:|---:|---:|---:|---:|---|---:|
| 5 | 50 | `160.99` | `24.96` | `57.40` | `58.49` | `0.0%` | `200: 50` | `99.95` |
| 10 | 100 | `62.38` | `165.95` | `200.81` | `207.53` | `0.0%` | `200: 100` | `103.97` |
| 15 | 120 | `51.18` | `294.81` | `325.78` | `340.20` | `0.0%` | `200: 120` | `108.45` |
| 25 | 150 | `51.65` | `483.26` | `587.53` | `738.05` | `0.0%` | `200: 150` | `109.47` |

`/api/public/catalogue` uses eager `joinedload(...)` and held `0%` errors through `conc=25`, though `p95` climbed ~10× from `conc=5` (`57.4 ms`) to `conc=25` (`587.53 ms`).

---

### Phase 2 — Authentication Rate Limit & Bcrypt CPU Saturation (`POST /api/auth/login`)

1. **Single-IP Brute-Force Test (40 requests, `conc=5`, `X-Forwarded-For: 203.0.113.77`):**
   - `200 OK`: `30`
   - `429 Too Many Requests`: `10` (`25.0%` rejected)
   - Throughput: `28.62 RPS`, `p95=254.95 ms`. Confirms `RATE_LIMIT_LOGIN_PER_MIN=30` enforces cleanly per trusted-forwarded client IP.

2. **Multi-IP Concurrent Login Burst (Distinct IPs bypassing per-IP limit):**

| Concurrency | Requests | RPS | `p50` (ms) | `p95` (ms) | `p99` (ms) | Error Rate | Status Breakdown | RSS (MB) |
|---:|---:|---:|---:|---:|---:|---:|---|---:|
| 15 | 30 | `39.40` | `352.28` | `429.66` | `437.90` | `0.0%` | `200: 30` | `124.19` |
| 30 | 60 | `38.07` | `694.88` | `855.62` | `1039.34` | `0.0%` | `200: 60` | `124.48` |
| 50 | 100 | `38.77` | `1087.46` | `1474.08` | `1739.74` | `0.0%` | `200: 100` | `124.75` |
| 80 | 160 | `39.08` | `1695.71` | `2248.04` | `2353.53` | `0.0%` | `200: 160` | `113.70` |
| **120** | **240** | **`31.83`** | **`3052.55`** | **`6978.39`** | **`7324.46`** | `0.0%` | `200: 240` | `114.78` |

- **Finding:** Single-process bcrypt verification saturates CPU at **~38–39 logins/sec**. Beyond 30 concurrent logins, queuing pushes `p95` above `1.4s` (`conc=50`) and nearly **`7.0s` (`conc=120`)** — enough to trigger browser `5s` timeouts or login stalls if 100+ users sign in simultaneously at auction start.

---

### Phase 3 — Concurrent Live Auction Bidding Contention (`POST /api/auction/1/bid`)
5 franchise owners (`owner_rs`, `owner_dt`, `owner_sw`, `owner_wc`, `owner_mm`) bidding concurrently with unique `client_request_id`s (`1.2s` cooldown between bursts):

| Concurrency | Requests | RPS | `p50` (ms) | `p95` (ms) | `p99` (ms) | Status Breakdown |
|---:|---:|---:|---:|---:|---:|---|
| 5 | 25 | `99.76` | `44.62` | `74.06` | `75.93` | `200: 25` |
| 15 | 45 | `80.98` | `150.42` | `332.48` | `338.97` | `200: 40`, `400: 5` (same-team lead guard) |
| 30 | 75 | `111.78` | `236.64` | `434.23` | `613.14` | `200: 21`, `400: 29`, `429: 25` (`RATE_LIMIT_BID_PER_SEC=10`) |
| 60 | 120 | `137.42` | `306.77` | `639.41` | `702.09` | `400: 50` (purse ceiling reached at `₹1.00 Cr`), `429: 70` |

- **Data Integrity Check Post-Storm:**
  - `post_storm_bid`: `10000000.0` (`₹1.00 Cr` exact franchise purse ceiling)
  - `purse_math_consistent`: **`true`** (`remaining_purse + spent_purse == initial_purse` for every team)
  - **Zero `500`s / SQLite `database is locked` errors**, confirming `get_tournament_lock(tournament_id)` + atomic transactions hold up cleanly under heavy write contention.

---

### Phase 4 — WebSocket Room Capacity & Broadcast Fan-Out (`/ws/public/auction/1`)
Stepped concurrent WebSocket connections consuming initial `state.sync` + measuring `overlay.updated` broadcast delivery latency across all open sockets:

| Target Sockets | Active Sockets | Rejected (`1013`) | Connect Batch (s) | Broadcast `p50` (ms) | Broadcast `p95` (ms) | Broadcast `max` (ms) | RSS (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 50 | 50 | `0` | `0.184` | `14.13` | `14.20` | `14.20` | `128.02` |
| 150 | 150 | `0` | `0.289` | `18.49` | `18.70` | `18.73` | `134.06` |
| **250** | **250** | **`0`** | `0.235` | `26.03` | `26.42` | `26.46` | `143.80` |
| **320** | **250** | **`70` (`InvalidStatus`)** | `0.157` | `28.00` | `28.34` | `28.37` | `148.66` |

- **Finding:** WebSocket fan-out is very fast (`26.42 ms` p95 across 250 clients, `+53 MB` total RSS over idle) until hitting the hard-configured room ceiling `MAX_WS_CONNECTIONS_PER_ROOM=250`, where connections 251–320 fail cleanly pre-accept (`1013 Room connection limit reached`). Note that a large tournament (e.g., 300+ mobile viewers + projector + OBS sources in one room) will start rejecting viewers at client #251 unless raised.

---

## Identified Bottlenecks & Recommended Fixes

| Priority | Bottleneck | Impact | Recommended Remediation |
|---|---|---|---|
| **P0** | SQLite uses SQLAlchemy default `QueuePool(5, 10)` in [database.py](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/core/database.py#L11-L13) | Exhausts at **15 concurrent HTTP requests**, causing `30s` hangs and `77–100%` timeouts | Use `NullPool` (or higher pool + `pool_timeout=5`) for SQLite WAL, and deploy **PostgreSQL** (`pool_size=20, max_overflow=20`) + multiple workers for cloud/production load. |
| **P0** | Uncached multi-query [build_auction_state()](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/services/auction_engine.py#L114-L320) | High DB connection hold time per `/state` read (`~15+` queries/req) triggers pool exhaustion early | Add short TTL/event-invalidated in-memory or Redis caching for `build_auction_state` & `sanitize_public_auction_state`, plus `joinedload` on queue/player/team queries. |
| **P1** | Multi-worker WebSocket & rate-limiter isolation | Single process handles `~250` room sockets and `~39` logins/sec; scaling to multiple Uvicorn workers breaks in-memory `ws_manager` & `RateLimiter` without Redis | Enable `REDIS_URL` for shared rate limiting and add Redis Pub/Sub backing in [ws_manager.py](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/services/ws_manager.py) for multi-worker deployments (`2–4+` workers lift bcrypt login ceiling linearly to `~150+` logins/sec). |
| **P2** | `MAX_WS_CONNECTIONS_PER_ROOM=250` | Public viewer overflow rejects viewer #251+ with `1013` | Keep operational `/ws/auction` capped strictly, and raise `MAX_WS_CONNECTIONS_PER_ROOM` (or separate `MAX_PUBLIC_WS_CONNECTIONS_PER_ROOM`) to `1000+` for public tournaments. |
