import asyncio
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.auction import (
    AuctionAuditEvent,
    AuctionQueue,
    AuctionResult,
    AuctionSession,
    Bid,
    PurseTransaction,
    TeamSquad,
)
from app.models.auth import User
from app.models.player import Player
from app.models.team import Team, TeamBidder
from app.models.tournament import AuctionSetting, PlayerCategory, Tournament
from app.services.utils import compute_bid_increment, create_notification, log_audit, to_decimal
from app.services.ws_manager import ws_manager


# Per-tournament asyncio locks to serialize single-process/SQLite actions;
# PostgreSQL deployments additionally acquire row-level FOR UPDATE locks.
_tournament_locks: Dict[int, asyncio.Lock] = defaultdict(asyncio.Lock)
_countdown_tasks: Dict[int, asyncio.Task] = {}
_intro_tasks: Dict[int, asyncio.Task] = {}


def get_tournament_lock(tournament_id: int) -> asyncio.Lock:
    return _tournament_locks[tournament_id]


def _is_postgres(db: Session) -> bool:
    try:
        bind = db.get_bind()
        return bool(bind and bind.dialect.name == "postgresql")
    except Exception:
        return False


def get_or_create_session(db: Session, tournament_id: int, for_update: bool = False) -> AuctionSession:
    t = db.query(Tournament).filter(Tournament.id == tournament_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Tournament not found")

    q = (
        db.query(AuctionSession)
        .filter(AuctionSession.tournament_id == tournament_id)
        .order_by(AuctionSession.id.desc())
    )
    if for_update and _is_postgres(db):
        q = q.with_for_update()
    session = q.first()
    if not session:
        settings = db.query(AuctionSetting).filter(AuctionSetting.tournament_id == tournament_id).first()
        cd = settings.countdown_seconds if settings else 30
        session = AuctionSession(
            tournament_id=tournament_id,
            name=f"{t.short_name} Live Auction",
            status="idle",
            countdown_remaining=cd,
            countdown_total=cd,
            event_seq=0,
        )
        db.add(session)
        db.commit()
        db.refresh(session)
    return session


def _record_auction_audit(
    db: Session,
    session: AuctionSession,
    actor: Optional[User],
    event_type: str,
    prev_state: Dict[str, Any],
    new_state: Dict[str, Any],
    transaction_ref: Optional[str] = None,
    client_request_id: Optional[str] = None,
) -> int:
    session.event_seq = (session.event_seq or 0) + 1
    db.add(
        AuctionAuditEvent(
            tournament_id=session.tournament_id,
            session_id=session.id,
            seq=session.event_seq,
            user_id=actor.id if actor else None,
            event_type=event_type,
            previous_state_json=prev_state,
            new_state_json=new_state,
            transaction_ref=transaction_ref,
            client_request_id=client_request_id,
        )
    )
    return session.event_seq


def _snapshot_session_fields(session: AuctionSession) -> Dict[str, Any]:
    return {
        "status": session.status,
        "current_player_id": session.current_player_id,
        "current_bid": str(session.current_bid) if session.current_bid is not None else None,
        "current_bidder_team_id": session.current_bidder_team_id,
        "seq": session.event_seq,
    }


def build_auction_state(db: Session, tournament_id: int) -> Dict[str, Any]:
    session = get_or_create_session(db, tournament_id)
    tournament = db.query(Tournament).filter(Tournament.id == tournament_id).first()
    settings = db.query(AuctionSetting).filter(AuctionSetting.tournament_id == tournament_id).first()

    current_player_data = None
    if session.current_player_id:
        p = db.query(Player).filter(Player.id == session.current_player_id).first()
        if p:
            cat = db.query(PlayerCategory).filter(PlayerCategory.id == p.category_id).first() if p.category_id else None
            current_player_data = {
                "id": p.id,
                "player_code": p.player_code,
                "full_name": p.full_name,
                "photo_url": p.photo_url,
                "city": p.city,
                "batting_style": p.batting_style,
                "bowling_style": p.bowling_style,
                "primary_role": p.primary_role,
                "classification": p.classification,
                "previous_teams": p.previous_teams,
                "achievements": p.achievements,
                "stats_json": p.stats_json or {},
                "base_price": float(p.base_price),
                "category_name": cat.name if cat else None,
                "category_code": cat.code if cat else None,
                "category_color": cat.color if cat else "#00D4FF",
                "status": p.status,
            }

    current_bidder_team = None
    if session.current_bidder_team_id:
        bt = db.query(Team).filter(Team.id == session.current_bidder_team_id).first()
        if bt:
            current_bidder_team = {
                "id": bt.id,
                "name": bt.name,
                "short_name": bt.short_name,
                "logo_url": bt.logo_url,
                "primary_color": bt.primary_color,
                "secondary_color": bt.secondary_color,
                "remaining_purse": float(bt.remaining_purse),
            }

    current_bid_dec = to_decimal(session.current_bid) if session.current_bid is not None else None
    tiers = settings.bid_increments_json if settings else []
    fallback_inc_dec = to_decimal(settings.base_bid_increment if settings else "50000")
    if current_bid_dec is not None and session.current_bidder_team_id is not None:
        next_inc_dec = compute_bid_increment(current_bid_dec, tiers, fallback_inc_dec)
        next_bid_dec = current_bid_dec + next_inc_dec
    elif current_player_data:
        base_dec = to_decimal(current_player_data["base_price"])
        next_inc_dec = compute_bid_increment(base_dec, tiers, fallback_inc_dec)
        next_bid_dec = base_dec
    else:
        next_inc_dec = fallback_inc_dec
        next_bid_dec = Decimal("0.00")

    # Recent bids for current player
    recent_bids: List[Dict[str, Any]] = []
    if session.current_player_id:
        bids_q = (
            db.query(Bid)
            .filter(
                Bid.session_id == session.id,
                Bid.player_id == session.current_player_id,
                Bid.is_undone == False,
            )
            .order_by(Bid.id.desc())
            .limit(12)
            .all()
        )
        team_ids = {b.team_id for b in bids_q}
        teams_map = {t.id: t for t in db.query(Team).filter(Team.id.in_(team_ids)).all()} if team_ids else {}
        for b in bids_q:
            t = teams_map.get(b.team_id)
            recent_bids.append({
                "id": b.id,
                "team_id": b.team_id,
                "team_name": t.name if t else "Unknown",
                "team_short": t.short_name if t else "TM",
                "team_color": t.primary_color if t else "#00D4FF",
                "amount": float(b.amount),
                "bid_type": b.bid_type,
                "created_at": b.created_at.isoformat(),
            })

    # Approved participating teams
    teams = (
        db.query(Team)
        .filter(Team.tournament_id == tournament_id, Team.status == "approved")
        .order_by(Team.id.asc())
        .all()
    )
    teams_data = [
        {
            "id": t.id,
            "team_code": t.team_code,
            "name": t.name,
            "short_name": t.short_name,
            "logo_url": t.logo_url,
            "primary_color": t.primary_color,
            "secondary_color": t.secondary_color,
            "initial_purse": float(t.initial_purse),
            "spent_purse": float(t.spent_purse),
            "remaining_purse": float(t.remaining_purse),
            "players_count": t.players_count,
        }
        for t in teams
    ]

    # Queue summary
    queue_rows = (
        db.query(AuctionQueue)
        .filter(AuctionQueue.session_id == session.id)
        .order_by(AuctionQueue.queue_order.asc())
        .all()
    )
    q_player_ids = {q.player_id for q in queue_rows}
    q_players_map = {p.id: p for p in db.query(Player).filter(Player.id.in_(q_player_ids)).all()} if q_player_ids else {}
    queue_data = []
    for q in queue_rows:
        qp = q_players_map.get(q.player_id)
        if qp:
            queue_data.append({
                "queue_id": q.id,
                "player_id": qp.id,
                "player_code": qp.player_code,
                "full_name": qp.full_name,
                "primary_role": qp.primary_role,
                "base_price": float(qp.base_price),
                "lot_number": q.lot_number,
                "queue_order": q.queue_order,
                "status": q.status,
                "photo_url": qp.photo_url,
            })

    # Last confirmed result (for SOLD/UNSOLD broadcast overlays)
    last_result_data = None
    if session.last_result_id:
        lr = db.query(AuctionResult).filter(AuctionResult.id == session.last_result_id, AuctionResult.is_undone == False).first()
        if lr:
            lp = db.query(Player).filter(Player.id == lr.player_id).first()
            lt = db.query(Team).filter(Team.id == lr.winning_team_id).first() if lr.winning_team_id else None
            last_result_data = {
                "id": lr.id,
                "status": lr.status,
                "final_price": float(lr.final_price),
                "base_price": float(lr.base_price),
                "player": {
                    "id": lp.id,
                    "player_code": lp.player_code,
                    "full_name": lp.full_name,
                    "photo_url": lp.photo_url,
                    "primary_role": lp.primary_role,
                } if lp else None,
                "winning_team": {
                    "id": lt.id,
                    "name": lt.name,
                    "short_name": lt.short_name,
                    "logo_url": lt.logo_url,
                    "primary_color": lt.primary_color,
                } if lt else None,
                "created_at": lr.created_at.isoformat(),
            }

    sold_count = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status == "sold").count()
    unsold_count = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status == "unsold").count()
    remaining_count = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status.in_(["approved", "queued", "on_auction"])).count()
    total_spent = sum((to_decimal(t.spent_purse) for t in teams), Decimal("0.00"))

    return {
        "tournament_id": tournament_id,
        "tournament_name": tournament.name if tournament else "Auction",
        "tournament_short_name": tournament.short_name if tournament else "MPL",
        "session_id": session.id,
        "session_name": session.name,
        "seq": session.event_seq or 0,
        "status": session.status,
        "current_player": current_player_data,
        "current_bid": float(current_bid_dec) if current_bid_dec is not None else None,
        "current_bidder_team": current_bidder_team,
        "next_bid_increment": float(next_inc_dec),
        "next_bid_amount": float(next_bid_dec),
        "countdown_remaining": session.countdown_remaining,
        "countdown_total": session.countdown_total,
        "active_overlay": session.active_overlay,
        "overlay_team_id": session.overlay_team_id,
        "recent_bids": recent_bids,
        "teams": teams_data,
        "queue": queue_data,
        "last_result": last_result_data,
        "stats": {
            "sold_count": sold_count,
            "unsold_count": unsold_count,
            "remaining_count": remaining_count,
            "total_spent": float(total_spent),
            "connected_clients": ws_manager.client_count(tournament_id),
        },
        "settings": {
            "initial_purse": float(settings.initial_purse) if settings else 10000000,
            "min_squad_size": settings.min_squad_size if settings else 11,
            "max_squad_size": settings.max_squad_size if settings else 18,
            "countdown_seconds": settings.countdown_seconds if settings else 30,
            "currency_symbol": settings.currency_symbol if settings else "₹",
        },
        "server_time": datetime.now(timezone.utc).isoformat(),
    }


def sanitize_public_auction_state(state: Dict[str, Any]) -> Dict[str, Any]:
    """Return approved public projector / OBS display subset without internal queue/admin details."""
    public = dict(state)
    public["queue"] = []
    stats = dict(state.get("stats") or {})
    stats.pop("connected_clients", None)
    public["stats"] = stats
    return public


async def _countdown_loop(tournament_id: int) -> None:
    try:
        while True:
            await asyncio.sleep(1.0)
            lock = get_tournament_lock(tournament_id)
            broadcast_val: Optional[int] = None
            async with lock:
                db = SessionLocal()
                try:
                    q = (
                        db.query(AuctionSession)
                        .filter(AuctionSession.tournament_id == tournament_id)
                        .order_by(AuctionSession.id.desc())
                    )
                    if _is_postgres(db):
                        q = q.with_for_update()
                    session = q.first()
                    if not session or session.status != "live" or not session.current_player_id:
                        break
                    if session.countdown_remaining > 0:
                        session.countdown_remaining -= 1
                        db.commit()
                        broadcast_val = session.countdown_remaining
                    else:
                        break
                finally:
                    db.close()

            if broadcast_val is not None:
                payload = {"tournament_id": tournament_id, "countdown_remaining": broadcast_val}
                await ws_manager.broadcast(tournament_id, "countdown.updated", payload, public_data=payload)
    except asyncio.CancelledError:
        return


def ensure_countdown_running(tournament_id: int) -> None:
    existing = _countdown_tasks.get(tournament_id)
    if existing and not existing.done():
        return
    try:
        loop = asyncio.get_running_loop()
        _countdown_tasks[tournament_id] = loop.create_task(_countdown_loop(tournament_id))
    except RuntimeError:
        pass


def stop_intro_task(tournament_id: int) -> None:
    task = _intro_tasks.pop(tournament_id, None)
    if task and not task.done():
        task.cancel()


def stop_countdown(tournament_id: int) -> None:
    stop_intro_task(tournament_id)
    task = _countdown_tasks.pop(tournament_id, None)
    if task and not task.done():
        task.cancel()


async def _intro_then_live_loop(tournament_id: int, expected_player_id: int, delay_seconds: float = 4.5) -> None:
    try:
        await asyncio.sleep(delay_seconds)
        lock = get_tournament_lock(tournament_id)
        updated_state: Optional[Dict[str, Any]] = None
        async with lock:
            db = SessionLocal()
            try:
                q = (
                    db.query(AuctionSession)
                    .filter(AuctionSession.tournament_id == tournament_id)
                    .order_by(AuctionSession.id.desc())
                )
                if _is_postgres(db):
                    q = q.with_for_update()
                session = q.first()
                if (
                    session
                    and session.status == "live"
                    and session.current_player_id == expected_player_id
                    and session.active_overlay == "intro"
                ):
                    session.active_overlay = "live"
                    session.event_seq = (session.event_seq or 0) + 1
                    db.commit()
                    updated_state = build_auction_state(db, tournament_id)
            finally:
                db.close()

        if updated_state is not None:
            ensure_countdown_running(tournament_id)
            await ws_manager.broadcast(
                tournament_id,
                "overlay.updated",
                updated_state,
                public_data=sanitize_public_auction_state(updated_state),
            )
    except asyncio.CancelledError:
        return


def schedule_intro_to_live(tournament_id: int, expected_player_id: int, delay_seconds: float = 4.5) -> None:
    stop_countdown(tournament_id)
    try:
        loop = asyncio.get_running_loop()
        _intro_tasks[tournament_id] = loop.create_task(
            _intro_then_live_loop(tournament_id, expected_player_id, delay_seconds=delay_seconds)
        )
    except RuntimeError:
        pass


async def start_auction(db: Session, tournament_id: int, actor: User) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)
        settings = db.query(AuctionSetting).filter(AuctionSetting.tournament_id == tournament_id).first()
        session.status = "live"
        if not session.started_at:
            session.started_at = datetime.now(timezone.utc)
        session.countdown_total = settings.countdown_seconds if settings else 30
        if not session.current_player_id:
            _select_next_player_internal(db, session)
        _record_auction_audit(db, session, actor, "auction.started", prev, _snapshot_session_fields(session))
        log_audit(db, "auction.started", "auction_session", session.id, user_id=actor.id, tournament_id=tournament_id)
        db.commit()
        state = build_auction_state(db, tournament_id)

    if state["current_player"]:
        if state.get("active_overlay") == "intro":
            schedule_intro_to_live(tournament_id, state["current_player"]["id"])
        else:
            ensure_countdown_running(tournament_id)
    await ws_manager.broadcast(tournament_id, "auction.started", state, public_data=sanitize_public_auction_state(state))
    return state


async def pause_auction(db: Session, tournament_id: int, actor: User) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)
        session.status = "paused"
        stop_countdown(tournament_id)
        _record_auction_audit(db, session, actor, "auction.paused", prev, _snapshot_session_fields(session))
        log_audit(db, "auction.paused", "auction_session", session.id, user_id=actor.id, tournament_id=tournament_id)
        db.commit()
        state = build_auction_state(db, tournament_id)

    await ws_manager.broadcast(tournament_id, "auction.paused", state, public_data=sanitize_public_auction_state(state))
    return state


async def resume_auction(db: Session, tournament_id: int, actor: User) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)
        session.status = "live"
        _record_auction_audit(db, session, actor, "auction.resumed", prev, _snapshot_session_fields(session))
        log_audit(db, "auction.resumed", "auction_session", session.id, user_id=actor.id, tournament_id=tournament_id)
        db.commit()
        state = build_auction_state(db, tournament_id)

    if state["current_player"]:
        ensure_countdown_running(tournament_id)
    await ws_manager.broadcast(tournament_id, "auction.resumed", state, public_data=sanitize_public_auction_state(state))
    return state


def _select_next_player_internal(db: Session, session: AuctionSession, specific_player_id: Optional[int] = None) -> Optional[Player]:
    settings = db.query(AuctionSetting).filter(AuctionSetting.tournament_id == session.tournament_id).first()
    cd = settings.countdown_seconds if settings else 30

    if session.current_queue_id:
        prev_q = db.query(AuctionQueue).filter(AuctionQueue.id == session.current_queue_id).first()
        if prev_q and prev_q.status == "active":
            prev_q.status = "waiting"
            prev_p = db.query(Player).filter(Player.id == prev_q.player_id).first()
            if prev_p and prev_p.status == "on_auction":
                prev_p.status = "queued"

    if specific_player_id is not None:
        player = db.query(Player).filter(
            Player.id == specific_player_id,
            Player.tournament_id == session.tournament_id,
        ).first()
        if not player:
            raise HTTPException(status_code=404, detail="Player not found in this tournament")
        if player.status == "sold":
            raise HTTPException(status_code=400, detail="Player is already SOLD")
        if player.status in {"pending", "rejected"}:
            raise HTTPException(status_code=400, detail="Player must be approved before entering auction")

        q_item = db.query(AuctionQueue).filter(
            AuctionQueue.session_id == session.id,
            AuctionQueue.player_id == player.id,
        ).first()
        if not q_item:
            max_order = db.query(AuctionQueue).filter(AuctionQueue.session_id == session.id).count() + 1
            q_item = AuctionQueue(
                session_id=session.id,
                player_id=player.id,
                queue_order=max_order,
                lot_number=f"LOT-{max_order:03d}",
                status="active",
            )
            db.add(q_item)
            db.flush()
        else:
            q_item.status = "active"
    else:
        q_item = (
            db.query(AuctionQueue)
            .filter(AuctionQueue.session_id == session.id, AuctionQueue.status == "waiting")
            .order_by(AuctionQueue.queue_order.asc())
            .first()
        )
        if not q_item:
            unassigned = (
                db.query(Player)
                .filter(Player.tournament_id == session.tournament_id, Player.status == "approved")
                .order_by(Player.id.asc())
                .first()
            )
            if not unassigned:
                session.current_player_id = None
                session.current_queue_id = None
                session.current_bid = None
                session.current_bidder_team_id = None
                session.current_bidder_user_id = None
                return None
            max_order = db.query(AuctionQueue).filter(AuctionQueue.session_id == session.id).count() + 1
            q_item = AuctionQueue(
                session_id=session.id,
                player_id=unassigned.id,
                queue_order=max_order,
                lot_number=f"LOT-{max_order:03d}",
                status="active",
            )
            db.add(q_item)
            db.flush()
            player = unassigned
        else:
            q_item.status = "active"
            player = db.query(Player).filter(Player.id == q_item.player_id).first()

    player.status = "on_auction"
    session.current_player_id = player.id
    session.current_queue_id = q_item.id
    session.current_bid = None
    session.current_bidder_team_id = None
    session.current_bidder_user_id = None
    session.countdown_remaining = cd
    session.countdown_total = cd
    session.active_overlay = "intro"
    return player


async def select_player_for_auction(
    db: Session,
    tournament_id: int,
    actor: User,
    player_id: Optional[int] = None,
) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)
        player = _select_next_player_internal(db, session, specific_player_id=player_id)
        if not player:
            session.status = "completed"
            session.ended_at = datetime.now(timezone.utc)
            stop_countdown(tournament_id)
            _record_auction_audit(db, session, actor, "auction.completed", prev, _snapshot_session_fields(session))
            log_audit(db, "auction.completed", "auction_session", session.id, user_id=actor.id, tournament_id=tournament_id)
            db.commit()
            state = build_auction_state(db, tournament_id)
            event = "auction.completed"
        else:
            event = "player.next" if player_id is None else "player.selected"
            _record_auction_audit(db, session, actor, event, prev, _snapshot_session_fields(session))
            log_audit(
                db,
                "player.selected",
                "player",
                player.id,
                user_id=actor.id,
                tournament_id=tournament_id,
                details={"player_code": player.player_code},
            )
            db.commit()
            state = build_auction_state(db, tournament_id)

    if state["status"] == "live" and state["current_player"]:
        schedule_intro_to_live(tournament_id, state["current_player"]["id"])
    await ws_manager.broadcast(tournament_id, event, state, public_data=sanitize_public_auction_state(state))
    return state


async def place_bid(
    db: Session,
    tournament_id: int,
    actor: User,
    requested_team_id: Optional[int] = None,
    requested_amount: Optional[float] = None,
    client_request_id: Optional[str] = None,
) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)

        if client_request_id:
            dup_bid = db.query(Bid).filter(
                Bid.session_id == session.id,
                Bid.client_request_id == client_request_id,
            ).first()
            if dup_bid:
                return build_auction_state(db, tournament_id)

        if session.status != "live":
            raise HTTPException(status_code=400, detail="Auction is not currently live")
        if not session.current_player_id:
            raise HTTPException(status_code=400, detail="No player is currently on the auction block")

        player = db.query(Player).filter(Player.id == session.current_player_id).first()
        if not player or player.status != "on_auction":
            raise HTTPException(status_code=400, detail="Current player is not active for bidding")

        role_name = actor.role.name if actor.role else "viewer"
        team: Optional[Team] = None

        if role_name in {"super_admin", "org_admin", "operator", "auction_operator", "auctioneer"}:
            if not requested_team_id:
                raise HTTPException(status_code=400, detail="Operator must specify team_id when placing a bid")
            tq = db.query(Team).filter(
                Team.id == requested_team_id,
                Team.tournament_id == tournament_id,
            )
            if _is_postgres(db):
                tq = tq.with_for_update()
            team = tq.first()
        elif role_name == "team":
            bidder_rec = (
                db.query(TeamBidder)
                .join(Team, Team.id == TeamBidder.team_id)
                .filter(
                    TeamBidder.user_id == actor.id,
                    TeamBidder.is_active == True,
                    Team.tournament_id == tournament_id,
                )
                .first()
            )
            if bidder_rec:
                tq = db.query(Team).filter(Team.id == bidder_rec.team_id)
                if _is_postgres(db):
                    tq = tq.with_for_update()
                team = tq.first()
            else:
                tq = db.query(Team).filter(
                    Team.owner_user_id == actor.id,
                    Team.tournament_id == tournament_id,
                )
                if _is_postgres(db):
                    tq = tq.with_for_update()
                team = tq.first()

            if not team:
                raise HTTPException(status_code=403, detail="You are not an active authorised bidder for any team in this tournament")
            if requested_team_id and requested_team_id != team.id:
                raise HTTPException(status_code=403, detail="You cannot place bids on behalf of another team")
        else:
            raise HTTPException(status_code=403, detail="Your role is not permitted to place bids")

        if not team or team.status != "approved":
            raise HTTPException(status_code=400, detail="Team is not approved for bidding")

        already_owned = db.query(TeamSquad).filter(
            TeamSquad.tournament_id == tournament_id,
            TeamSquad.player_id == player.id,
        ).first()
        if already_owned:
            raise HTTPException(status_code=409, detail="Player is already assigned to a squad")

        if session.current_bidder_team_id == team.id:
            raise HTTPException(status_code=400, detail="Your team already holds the highest bid")

        settings = db.query(AuctionSetting).filter(AuctionSetting.tournament_id == tournament_id).first()
        max_squad = settings.max_squad_size if settings else 18
        if team.players_count >= max_squad:
            raise HTTPException(status_code=400, detail=f"{team.name} has already reached the maximum squad size ({max_squad})")

        tiers = settings.bid_increments_json if settings else []
        fallback_inc = to_decimal(settings.base_bid_increment if settings else "50000")
        base_price = to_decimal(player.base_price)

        is_opening = session.current_bid is None or session.current_bidder_team_id is None
        if is_opening:
            min_allowed = base_price
            bid_amount = to_decimal(requested_amount) if requested_amount is not None else min_allowed
            if bid_amount < min_allowed:
                raise HTTPException(status_code=400, detail=f"Opening bid must be at least base price ₹{int(min_allowed):,}")
        else:
            curr = to_decimal(session.current_bid)
            inc = compute_bid_increment(curr, tiers, fallback_inc)
            min_allowed = curr + inc
            bid_amount = to_decimal(requested_amount) if requested_amount is not None else min_allowed
            if bid_amount < min_allowed:
                raise HTTPException(
                    status_code=400,
                    detail=f"Bid ₹{int(bid_amount):,} is below minimum required bid ₹{int(min_allowed):,}",
                )

        if to_decimal(team.remaining_purse) < bid_amount:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient purse! {team.name} has ₹{int(to_decimal(team.remaining_purse)):,} remaining.",
            )

        bid = Bid(
            session_id=session.id,
            player_id=player.id,
            team_id=team.id,
            bidder_user_id=actor.id,
            amount=bid_amount,
            bid_type="opening" if is_opening else "bid",
            client_request_id=client_request_id,
        )
        db.add(bid)

        session.current_bid = bid_amount
        session.current_bidder_team_id = team.id
        session.current_bidder_user_id = actor.id
        if session.active_overlay == "intro":
            session.active_overlay = "live"
        if not settings or settings.reset_countdown_on_bid:
            session.countdown_remaining = session.countdown_total

        _record_auction_audit(
            db,
            session,
            actor,
            "bid.placed",
            prev,
            _snapshot_session_fields(session),
            client_request_id=client_request_id,
        )
        log_audit(
            db,
            "bid.placed",
            "bid",
            player.id,
            user_id=actor.id,
            tournament_id=tournament_id,
            details={"team_id": team.id, "amount": str(bid_amount)},
        )
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if client_request_id:
                return build_auction_state(db, tournament_id)
            raise
        state = build_auction_state(db, tournament_id)

    ensure_countdown_running(tournament_id)
    await ws_manager.broadcast(tournament_id, "bid.placed", state, public_data=sanitize_public_auction_state(state))
    return state


async def mark_player_sold(db: Session, tournament_id: int, actor: User) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)
        if not session.current_player_id:
            raise HTTPException(status_code=400, detail="No active player on auction block")
        if not session.current_bidder_team_id or session.current_bid is None:
            raise HTTPException(status_code=400, detail="Cannot mark SOLD without an active winning bid")

        player = db.query(Player).filter(Player.id == session.current_player_id).first()
        tq = db.query(Team).filter(Team.id == session.current_bidder_team_id)
        if _is_postgres(db):
            tq = tq.with_for_update()
        team = tq.first()
        if not player or not team:
            raise HTTPException(status_code=404, detail="Player or winning team not found")

        final_price = to_decimal(session.current_bid)
        rem_purse = to_decimal(team.remaining_purse)
        if rem_purse < final_price:
            raise HTTPException(status_code=400, detail="Winning team no longer has sufficient remaining purse")

        existing_squad = db.query(TeamSquad).filter(
            TeamSquad.tournament_id == tournament_id,
            TeamSquad.player_id == player.id,
        ).first()
        if existing_squad:
            raise HTTPException(status_code=409, detail="Player already exists in a team squad")

        result = AuctionResult(
            session_id=session.id,
            tournament_id=tournament_id,
            player_id=player.id,
            winning_team_id=team.id,
            final_price=final_price,
            base_price=to_decimal(player.base_price),
            status="sold",
            confirmed_by=actor.id,
        )
        db.add(result)
        db.flush()

        db.add(
            TeamSquad(
                tournament_id=tournament_id,
                team_id=team.id,
                player_id=player.id,
                purchase_price=final_price,
                auction_result_id=result.id,
            )
        )

        bal_before = rem_purse
        bal_after = bal_before - final_price
        team.spent_purse = to_decimal(team.spent_purse) + final_price
        team.remaining_purse = bal_after
        team.players_count += 1

        tx = PurseTransaction(
            tournament_id=tournament_id,
            team_id=team.id,
            player_id=player.id,
            auction_result_id=result.id,
            transaction_type="player_purchase",
            amount=final_price,
            balance_before=bal_before,
            balance_after=bal_after,
            description=f"Purchased {player.full_name} ({player.player_code}) for ₹{int(final_price):,}",
            created_by=actor.id,
        )
        db.add(tx)
        db.flush()

        player.status = "sold"
        player.sold_price = final_price
        player.sold_team_id = team.id

        if session.current_queue_id:
            q_item = db.query(AuctionQueue).filter(AuctionQueue.id == session.current_queue_id).first()
            if q_item:
                q_item.status = "sold"

        session.last_result_id = result.id
        session.current_player_id = None
        session.current_queue_id = None
        session.current_bid = None
        session.current_bidder_team_id = None
        session.current_bidder_user_id = None
        session.active_overlay = "sold"
        stop_countdown(tournament_id)

        if team.owner_user_id:
            create_notification(
                db,
                user_id=team.owner_user_id,
                tournament_id=tournament_id,
                title="Player Purchased!",
                message=f"{team.name} acquired {player.full_name} for ₹{int(final_price):,}. Remaining purse: ₹{int(bal_after):,}.",
                category="success",
                link="/team",
            )
        if player.user_id:
            create_notification(
                db,
                user_id=player.user_id,
                tournament_id=tournament_id,
                title="SOLD in Auction!",
                message=f"You were SOLD to {team.name} for ₹{int(final_price):,}!",
                category="success",
                link="/player",
            )

        _record_auction_audit(
            db,
            session,
            actor,
            "player.sold",
            prev,
            _snapshot_session_fields(session),
            transaction_ref=f"purse_tx:{tx.id}",
        )
        log_audit(
            db,
            "player.sold",
            "auction_result",
            result.id,
            user_id=actor.id,
            tournament_id=tournament_id,
            details={"player_id": player.id, "team_id": team.id, "price": str(final_price)},
        )
        db.commit()
        state = build_auction_state(db, tournament_id)

    pub_state = sanitize_public_auction_state(state)
    await ws_manager.broadcast(tournament_id, "player.sold", state, public_data=pub_state)
    await ws_manager.broadcast(
        tournament_id,
        "team.purse.updated",
        {"teams": state["teams"], "seq": state["seq"]},
        public_data={"teams": state["teams"], "seq": state["seq"]},
    )
    return state


async def mark_player_unsold(db: Session, tournament_id: int, actor: User) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)
        if not session.current_player_id:
            raise HTTPException(status_code=400, detail="No active player on auction block")

        player = db.query(Player).filter(Player.id == session.current_player_id).first()
        if not player:
            raise HTTPException(status_code=404, detail="Player not found")

        result = AuctionResult(
            session_id=session.id,
            tournament_id=tournament_id,
            player_id=player.id,
            winning_team_id=None,
            final_price=Decimal("0.00"),
            base_price=to_decimal(player.base_price),
            status="unsold",
            confirmed_by=actor.id,
        )
        db.add(result)
        db.flush()

        player.status = "unsold"
        player.sold_price = None
        player.sold_team_id = None

        if session.current_queue_id:
            q_item = db.query(AuctionQueue).filter(AuctionQueue.id == session.current_queue_id).first()
            if q_item:
                q_item.status = "unsold"

        session.last_result_id = result.id
        session.current_player_id = None
        session.current_queue_id = None
        session.current_bid = None
        session.current_bidder_team_id = None
        session.current_bidder_user_id = None
        session.active_overlay = "unsold"
        stop_countdown(tournament_id)

        _record_auction_audit(
            db,
            session,
            actor,
            "player.unsold",
            prev,
            _snapshot_session_fields(session),
            transaction_ref=f"result:{result.id}",
        )
        log_audit(
            db,
            "player.unsold",
            "auction_result",
            result.id,
            user_id=actor.id,
            tournament_id=tournament_id,
            details={"player_id": player.id},
        )
        db.commit()
        state = build_auction_state(db, tournament_id)

    await ws_manager.broadcast(tournament_id, "player.unsold", state, public_data=sanitize_public_auction_state(state))
    return state


async def undo_last_action(db: Session, tournament_id: int, actor: User) -> Dict[str, Any]:
    async with get_tournament_lock(tournament_id):
        session = get_or_create_session(db, tournament_id, for_update=True)
        prev = _snapshot_session_fields(session)

        if session.current_player_id:
            latest_bid = (
                db.query(Bid)
                .filter(
                    Bid.session_id == session.id,
                    Bid.player_id == session.current_player_id,
                    Bid.is_undone == False,
                )
                .order_by(Bid.id.desc())
                .first()
            )
            if not latest_bid:
                raise HTTPException(status_code=400, detail="No active bids to undo for current player")

            latest_bid.is_undone = True
            prev_bid = (
                db.query(Bid)
                .filter(
                    Bid.session_id == session.id,
                    Bid.player_id == session.current_player_id,
                    Bid.is_undone == False,
                    Bid.id < latest_bid.id,
                )
                .order_by(Bid.id.desc())
                .first()
            )
            if prev_bid:
                session.current_bid = prev_bid.amount
                session.current_bidder_team_id = prev_bid.team_id
                session.current_bidder_user_id = prev_bid.bidder_user_id
            else:
                session.current_bid = None
                session.current_bidder_team_id = None
                session.current_bidder_user_id = None

            session.countdown_remaining = session.countdown_total
            _record_auction_audit(db, session, actor, "bid.undone", prev, _snapshot_session_fields(session), transaction_ref=f"bid:{latest_bid.id}")
            log_audit(db, "bid.undone", "bid", latest_bid.id, user_id=actor.id, tournament_id=tournament_id)
            db.commit()
            state = build_auction_state(db, tournament_id)
            event = "bid.updated"

        else:
            last_res = (
                db.query(AuctionResult)
                .filter(AuctionResult.session_id == session.id, AuctionResult.is_undone == False)
                .order_by(AuctionResult.id.desc())
                .first()
            )
            if not last_res:
                raise HTTPException(status_code=400, detail="No recent auction action available to undo")

            player = db.query(Player).filter(Player.id == last_res.player_id).first()
            tx_ref = f"result:{last_res.id}"
            if last_res.status == "sold" and last_res.winning_team_id:
                tq = db.query(Team).filter(Team.id == last_res.winning_team_id)
                if _is_postgres(db):
                    tq = tq.with_for_update()
                team = tq.first()
                squad_entry = db.query(TeamSquad).filter(TeamSquad.auction_result_id == last_res.id).first()
                if squad_entry:
                    db.delete(squad_entry)
                if team:
                    refund = to_decimal(last_res.final_price)
                    bal_before = to_decimal(team.remaining_purse)
                    bal_after = bal_before + refund
                    team.spent_purse = max(Decimal("0.00"), to_decimal(team.spent_purse) - refund)
                    team.remaining_purse = bal_after
                    team.players_count = max(0, team.players_count - 1)
                    tx = PurseTransaction(
                        tournament_id=tournament_id,
                        team_id=team.id,
                        player_id=last_res.player_id,
                        auction_result_id=last_res.id,
                        transaction_type="undo_refund",
                        amount=refund,
                        balance_before=bal_before,
                        balance_after=bal_after,
                        description=f"Undo refund for {player.full_name if player else 'player'}",
                        created_by=actor.id,
                    )
                    db.add(tx)
                    db.flush()
                    tx_ref = f"purse_tx:{tx.id}"

            last_res.is_undone = True
            last_res.undone_at = datetime.now(timezone.utc)
            last_res.undone_by = actor.id

            if player:
                player.status = "on_auction"
                player.sold_price = None
                player.sold_team_id = None

                q_item = db.query(AuctionQueue).filter(
                    AuctionQueue.session_id == session.id,
                    AuctionQueue.player_id == player.id,
                ).first()
                if q_item:
                    q_item.status = "active"
                    session.current_queue_id = q_item.id

                last_bid = (
                    db.query(Bid)
                    .filter(
                        Bid.session_id == session.id,
                        Bid.player_id == player.id,
                        Bid.is_undone == False,
                    )
                    .order_by(Bid.id.desc())
                    .first()
                )
                session.current_player_id = player.id
                session.current_bid = last_bid.amount if last_bid else None
                session.current_bidder_team_id = last_bid.team_id if last_bid else None
                session.current_bidder_user_id = last_bid.bidder_user_id if last_bid else None
                session.countdown_remaining = session.countdown_total
                session.active_overlay = "live"

            session.last_result_id = None
            _record_auction_audit(db, session, actor, "result.undone", prev, _snapshot_session_fields(session), transaction_ref=tx_ref)
            log_audit(db, "result.undone", "auction_result", last_res.id, user_id=actor.id, tournament_id=tournament_id)
            db.commit()
            state = build_auction_state(db, tournament_id)
            event = "bid.updated"

    if state["status"] == "live" and state["current_player"]:
        ensure_countdown_running(tournament_id)
    pub_state = sanitize_public_auction_state(state)
    await ws_manager.broadcast(tournament_id, event, state, public_data=pub_state)
    await ws_manager.broadcast(
        tournament_id,
        "team.purse.updated",
        {"teams": state["teams"], "seq": state["seq"]},
        public_data={"teams": state["teams"], "seq": state["seq"]},
    )
    return state
