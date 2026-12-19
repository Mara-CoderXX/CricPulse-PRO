# CricPulse Pro — Live Bidding Durability & Crash-Safety Audit (Phase 0)

**Audit Scope:** Read-only code inspection of the backend auction engine, database configuration, models, WebSocket broadcast layer, and money/result write paths.  
**Base Commit Observed:** `5f39e7a` (`dev`)

---

## 1. Full Bid Path Trace (`POST /api/auction/{tournament_id}/bid`)

Route handler: [auction.py](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/api/routes/auction.py#L197-L216) -> Domain handler: [auction_engine.py](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/services/auction_engine.py#L630-L798).

1. **Auth, RBAC, Tenant & Feature Gates (`auction.py:198-208`):**
   - `require_roles(...)` verifies `super_admin`, `org_admin`, `operator`, `auction_operator`, `auctioneer`, or `team`.
   - `get_current_organisation` + `assert_tournament_in_org` enforces tenant isolation (`auction.py:203, 207`).
   - `require_feature("auction_engine")` validates entitlement (`auction.py:204`).
   - `check_rate_limit(f"bid:{current_user.id}", ...)` enforces `RATE_LIMIT_BID_PER_SEC=10` (`auction.py:208`).
2. **Lock Acquisition & Session Fetch (`auction_engine.py:638-640`):**
   - Acquires per-process `asyncio.Lock` via `get_tournament_lock(tournament_id)` (`auction_engine.py:30, 35-36`).
   - Calls `get_or_create_session(db, tournament_id, for_update=True)`: runs `SELECT ... FOR UPDATE` on PostgreSQL only (`auction_engine.py:57-58`). On SQLite, `with_for_update()` is skipped. If no session row exists yet, line `72` runs an early `db.commit()` to persist an `idle` `AuctionSession`.
3. **Idempotency Pre-Check (`auction_engine.py:642-648`):**
   - If `client_request_id` is provided, checks `Bid` for `(session_id, client_request_id)` and returns `build_auction_state(db, tournament_id)` if found.
4. **Business & Financial Validation (`auction_engine.py:650-747`):**
   - Checks `session.status == "live"`, `session.current_player_id` present, `player.status == "on_auction"`.
   - Resolves `Team` (with `with_for_update()` on PostgreSQL at `670, 686, 694`), checks `team.status == "approved"`, `TeamSquad` absence (`707-712`), not already leading (`714-715`), squad size `< max_squad_size` (`719-720`), `Decimal` opening/minimum increment (`726-741`), and `to_decimal(team.remaining_purse) >= bid_amount` (`743-747`).
5. **Staged Writes (`auction_engine.py:749-785`):**
   - Inserts `Bid` row (`749-758`).
   - Updates `AuctionSession`: `current_bid`, `current_bidder_team_id`, `current_bidder_user_id`, flips `active_overlay` from `"intro"` to `"live"` (`760-764`), resets `countdown_remaining = countdown_total` (`765-766`).
   - Calls `_record_auction_audit` (`768-776`): increments `session.event_seq += 1` and adds `AuctionAuditEvent` (`auction_engine.py:77-101`).
   - Calls `log_audit` (`777-785`): adds `AuditLog`.
6. **Commit & Integrity Handling (`auction_engine.py:786-793`):**
   - Executes single `db.commit()` (`787`). On `IntegrityError`, calls `db.rollback()` and returns `build_auction_state` if `client_request_id` was provided (`788-792`).
   - Rebuilds full response dict `state = build_auction_state(db, tournament_id)` (`793`).
7. **Post-Commit Timer & Broadcast (`auction_engine.py:795-797`):**
   - Releases `asyncio.Lock` at end of `async with` block (`794`).
   - Calls `ensure_countdown_running(tournament_id)` (`795`) — spawns in-memory asyncio timer task.
   - Calls `await ws_manager.broadcast(tournament_id, "bid.placed", state, public_data=...)` (`796`).
   - Returns `state` (`HTTP 200`, `797`).

### Crash / Failure Points Along the Bid Path
| Location | Crash / Failure Scenario | Consequence Today |
|---|---|---|
| `database.py:26` + `auction_engine.py:787` | Power loss / OS crash immediately after `db.commit()` returns `HTTP 200` | **Acknowledged bid can be lost on SQLite.** `PRAGMA synchronous=NORMAL` in WAL mode does not `fsync` every transaction commit to stable storage. |
| `auction_engine.py:787 -> 797` | `SIGKILL` after `db.commit()` (`787`) and before `ws_manager.broadcast` (`796`) / HTTP response (`797`) | DB commits the bid and increments `event_seq`, **but WS clients never receive `bid.placed`** and no persistent outbox exists to replay on restart. Clients stay stale until they manually reconnect or request `"sync"`. |
| `auction_engine.py:794 -> 796` | Concurrent bid tasks releasing `asyncio.Lock` (`794`) before `ws_manager.broadcast` (`796`) | Broadcast ordering is not serialized with commit order; Task B (`seq=N+1`) can broadcast before Task A (`seq=N`), causing client sequence-gap drops/resync flaps. |
| `auction_engine.py:642-648, 790` + `schemas.py:250` | Client retries a bid without `client_request_id` (field is optional/nullable) after timeout | **Duplicate bid applies** (if another team outbid in between) or fails with `400` ("already holds highest bid"). Additionally, `uq_bid_session_client_req` is scoped by `session_id` rather than `tournament_id`. |
| `auction_engine.py:795` | `SIGKILL` after commit (`787`) | Countdown timer task (`_countdown_tasks`) vanishes; on restart, countdown remains frozen indefinitely until manual operator action. |
| `database.py:11-12` + `auction_engine.py:30` | Multi-worker SQLite deployment (`--workers > 1`) | `_tournament_locks` is process-local and `with_for_update()` is disabled on SQLite, allowing cross-worker races; SQLite also uses `QueuePool(5, 10)` which exhausts at 15 concurrent HTTP connections. |

---

## 2. Database PRAGMAs & Commit Settings

### SQLite (`backend/app/core/database.py:8-27`)
- `engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}` (`database.py:12` — sets pysqlite busy timeout to `30s` at connect time).
- Connection PRAGMAs executed in `_set_sqlite_pragma` (`database.py:21-27`):
  - `PRAGMA journal_mode=WAL;` (`line 24`)
  - `PRAGMA foreign_keys=ON;` (`line 25`)
  - `PRAGMA synchronous=NORMAL;` (`line 26`) — **not power-loss durable** (`FULL` or `EXTRA` required for `fsync` per commit in WAL).
  - `PRAGMA busy_timeout`: **not explicitly issued** in `_set_sqlite_pragma` (relies implicitly on `connect_args["timeout": 30]`).
- Pooling: SQLite inherits SQLAlchemy's default `QueuePool(pool_size=5, max_overflow=10)` (`15` connections max), which caused `QueuePool` timeouts at 15 concurrent readers during load testing.

### PostgreSQL (`backend/app/core/database.py:13-16, 29`)
- `pool_pre_ping=True, pool_size=20, max_overflow=20`.
- `SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)`.
- No explicit `SET LOCAL synchronous_commit = on` (or `remote_apply`/`remote_write`) is issued per bid/money transaction; relies solely on server-side PostgreSQL defaults.

---

## 3. Broadcast Timing Relative to Commit

Across all handlers in [auction_engine.py](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/services/auction_engine.py) and [auction.py](file:///Users/satyamsinghxx/Desktop/auction%20antigravity/backend/app/api/routes/auction.py), `ws_manager.broadcast(...)` is always called **after** `db.commit()`:
- `place_bid`: `db.commit()` (`787`) -> `ws_manager.broadcast` (`796`)
- `mark_player_sold`: `db.commit()` (`930`) -> `ws_manager.broadcast` (`934`, `935`)
- `mark_player_unsold`: `db.commit()` (`1004`) -> `ws_manager.broadcast` (`1007`)
- `undo_last_action`: `db.commit()` (`1054` / `1138`) -> `ws_manager.broadcast` (`1145`, `1146`)
- `start_auction` (`458 -> 466`), `pause_auction` (`478 -> 481`), `resume_auction` (`492 -> 497`), `select_player_for_auction` (`606 / 621 -> 626`)
- `_intro_then_live_loop` (`417 -> 424`), `_countdown_loop` (`355 -> 364`)
- `build_auction_queue` (`auction.py:129 -> 131`), `api_update_overlay` (`auction.py:274 -> 276`)

**Key Gap:** Broadcasts are **fire-and-forget over memory** (`ConnectionManager._rooms`). There is **no outbox mechanism**, so any crash between `db.commit()` and `ws_manager.broadcast()` (or any transient WebSocket drop) loses delivery permanently unless the client manually reconnects/requests `"sync"`. Additionally, `_countdown_loop` (`353-364`) commits and broadcasts `countdown.updated` without an `AuctionAuditEvent` row or `seq` number, and broadcasts occur outside `_tournament_locks` without strict ordering guarantees.

---

## 4. In-Memory State & Crash Behavior

| State Item | Storage Location | Crash / Restart Behavior Today |
|---|---|---|
| `_tournament_locks` | `auction_engine.py:30` (`defaultdict(asyncio.Lock)`) | Recreated empty on restart; single-process only. |
| Countdown value (`countdown_remaining`) | `auction_sessions.countdown_remaining` integer (`models/auction.py:32`) written every 1s by `_countdown_loop` (`auction_engine.py:354-355`) | Persisted integer survives crash, **but countdown has no `countdown_ends_at` deadline** and `_countdown_tasks` is empty on restart. Nothing in `main.py` lifespan resumes it — countdown stays **frozen permanently** on restart. |
| Countdown timer task (`_countdown_tasks`) | `auction_engine.py:31` (`Dict[int, asyncio.Task]`) | Lost completely on `SIGKILL`; no startup restoration hook exists in `main.py`. |
| Intro-to-live timer (`_intro_tasks`, `4.5s`) | `auction_engine.py:32, 393-443` | Lost completely on `SIGKILL`; `session.active_overlay` stays stuck on `"intro"` and countdown never starts until manual operator intervention. |
| Overlay state (`active_overlay`, `overlay_team_id`) | DB columns `auction_sessions.active_overlay`, `overlay_team_id` (`models/auction.py:37-38`) | Persisted in DB and survives crash (except `"intro"` stalling due to lost `_intro_tasks`). |
| Queue position (`queue_order`, `status`) | DB table `auction_queue` + `auction_sessions.current_queue_id` (`models/auction.py:27, 49-59`) | Persisted in DB and survives crash. |
| Active WebSocket rooms (`_rooms`) | `ws_manager.py:16` | Lost on restart; clients detect disconnect and reconnect to `/ws/*`. No server `generation` counter exists. |
| Fallback rate limiter (`_buckets`) | `rate_limit.py:45-46` | Lost on restart unless `REDIS_URL` is configured. |

---

## 5. Idempotency Key Storage & Enforcement

- **Storage (`models/auction.py:66, 76`, migration `p1a2b3c4d5e6:36`):** Stored on `bids.client_request_id` (`String(80)`, nullable, indexed) with `UniqueConstraint("session_id", "client_request_id", name="uq_bid_session_client_req")`. Also stored (unconstrained) on `auction_audit_events.client_request_id` (`models/auction.py:142`).
- **Enforcement (`auction_engine.py:642-648, 786-792`):**
  - Pre-check queries `Bid` by `(session_id, client_request_id)` before validation and returns `build_auction_state(db, tournament_id)`.
  - Concurrent fallback catches `sqlalchemy.exc.IntegrityError` around `db.commit()`, calls `db.rollback()`, and returns `build_auction_state(db, tournament_id)`.
- **Limitations:**
  1. Scoped per `session_id` instead of `tournament_id` (`bids` lacks `tournament_id`).
  2. `client_request_id` is nullable; calls omitting it have no idempotency protection.
  3. Does not guarantee exact replay of the *original* bid's response snapshot if subsequent bids/events already advanced `session` before retry (returns current state instead).

---

## 6. Other Money, Purse & Result Write Paths

| Operation | File & Lines | Writes Performed | Atomicity & Gaps |
|---|---|---|---|
| **Mark SOLD** (`mark_player_sold`) | `auction_engine.py:800-941` | `AuctionResult`, `TeamSquad`, `Team` (`spent_purse`, `remaining_purse`, `players_count`), `PurseTransaction("player_purchase")`, `Player`, `AuctionQueue`, `AuctionSession`, `Notification` (×2), `AuctionAuditEvent`, `AuditLog` | **Single transaction** (`db.commit()` at `930`; `db.flush()` at `840, 871`). Money columns are `Numeric(14, 2)` rupees (`float()` on JSON output), not integer paise. |
| **Mark UNSOLD** (`mark_player_unsold`) | `auction_engine.py:944-1008` | `AuctionResult`, `Player`, `AuctionQueue`, `AuctionSession`, `AuctionAuditEvent`, `AuditLog` | **Single transaction** (`db.commit()` at `1004`). |
| **Undo Last Bid / Result** (`undo_last_action`) | `auction_engine.py:1011-1152` | Bid undo: marks `Bid.is_undone`, updates `AuctionSession`, adds `AuctionAuditEvent` + `AuditLog` (`db.commit()` at `1054`). Result undo: deletes `TeamSquad`, refunds `Team`, writes `PurseTransaction("undo_refund")`, marks `AuctionResult.is_undone`, restores `Player`/`AuctionQueue`/`AuctionSession`, adds `AuctionAuditEvent` + `AuditLog` (`db.commit()` at `1138`). | **Single transaction** per branch. On result undo, automatically resumes `"live"` + countdown (`1133, 1143`). |
| **Team Registration** (`register_team`) | `teams.py:361-459` | Creates `Team` (`initial_purse`, `remaining_purse`, `spent_purse=0`), `TeamMember`, `AuditLog` | Single `db.commit()` (`457`), **no `PurseTransaction` created until approval**. |
| **Team Approval** (`review_team`) | `teams.py:462-545` | Updates `Team.status`, creates `PurseTransaction("initial_allocation")` (`491-502`), activates `TeamBidder`, adds `Notification` + `AuditLog` | Single `db.commit()` (`536`), followed by best-effort transactional email (`538-544`). |
| **Tournament Settings Update** (`update_auction_settings`) | `tournaments.py:205-232` | Updates `AuctionSetting`, overwrites `Team.initial_purse` & `Team.remaining_purse` for unspent teams (`222-226`), adds `AuditLog` | Single `db.commit()` (`229`), **but does not write a `PurseTransaction` adjustment** if the team already received `initial_allocation` on prior approval! |
| **Tournament Creation / Initial Seed** | `tournaments.py`, `seed.py:437-459` | Creates `AuctionSetting`, `Team` purses, `PurseTransaction("initial_allocation")` | Seed runs in dev/demo only; `Numeric(14, 2)` rupees used throughout. |
| **Integer Paise Note** | `models/auction.py`, `models/team.py`, `models/player.py`, `models/tournament.py` | Commercial `payments.py` uses `amount_paise` (`Integer`), whereas all auction tables store **rupees as `Numeric(14, 2)`** and serialize via `float(...)`. | Note: Phase 1+ must preserve existing `remaining_purse + spent_purse == initial_purse` precision (using exact `Decimal` / paise-safe arithmetic and checking any `Numeric` vs paise migration impact carefully). |
