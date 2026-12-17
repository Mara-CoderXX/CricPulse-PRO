from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.api.deps import check_rate_limit, get_client_ip, get_current_user, require_roles
from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.models.auth import User
from app.models.auction import AuctionQueue
from app.models.player import Player
from app.schemas.schemas import (
    BidPlaceRequest,
    OverlayUpdateRequest,
    QueueBuildRequest,
    SelectPlayerRequest,
)
from app.services.auction_engine import (
    build_auction_state,
    get_or_create_session,
    mark_player_sold,
    mark_player_unsold,
    pause_auction,
    place_bid,
    resume_auction,
    select_player_for_auction,
    start_auction,
    undo_last_action,
)
from app.services.ws_manager import ws_manager

router = APIRouter(tags=["Live Auction"])
ws_router = APIRouter(tags=["Live Auction WebSocket"])
settings = get_settings()


@router.get("/auction/{tournament_id}/state")
def get_auction_state(tournament_id: int, db: Session = Depends(get_db)):
    return build_auction_state(db, tournament_id)


@router.post("/auction/{tournament_id}/queue/build")
async def build_auction_queue(
    tournament_id: int,
    payload: QueueBuildRequest,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auction_operator")),
    db: Session = Depends(get_db),
):
    session = get_or_create_session(db, tournament_id)
    existing_player_ids = {
        q.player_id for q in db.query(AuctionQueue).filter(AuctionQueue.session_id == session.id).all()
    }

    if payload.player_ids:
        players = db.query(Player).filter(
            Player.tournament_id == tournament_id,
            Player.id.in_(payload.player_ids),
            Player.status.in_(["approved", "queued", "unsold"]),
        ).all()
        order_map = {pid: idx for idx, pid in enumerate(payload.player_ids)}
        players.sort(key=lambda p: order_map.get(p.id, 9999))
    else:
        players = db.query(Player).filter(
            Player.tournament_id == tournament_id,
            Player.status.in_(["approved", "queued"]),
        ).order_by(Player.id.asc()).all()

    next_order = db.query(AuctionQueue).filter(AuctionQueue.session_id == session.id).count()
    added = 0
    for p in players:
        if p.id in existing_player_ids:
            # If player was unsold and explicitly re-queued
            q = db.query(AuctionQueue).filter(AuctionQueue.session_id == session.id, AuctionQueue.player_id == p.id).first()
            if q and q.status == "unsold" and payload.player_ids:
                q.status = "waiting"
                p.status = "queued"
                added += 1
            continue
        next_order += 1
        p.status = "queued"
        db.add(
            AuctionQueue(
                session_id=session.id,
                player_id=p.id,
                queue_order=next_order,
                lot_number=f"LOT-{next_order:03d}",
                status="waiting",
            )
        )
        added += 1

    db.commit()
    state = build_auction_state(db, tournament_id)
    await ws_manager.broadcast(tournament_id, "queue.updated", state)
    return {"added": added, "state": state}


@router.post("/auction/{tournament_id}/start")
async def api_start_auction(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auctioneer", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await start_auction(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/pause")
async def api_pause_auction(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auctioneer", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await pause_auction(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/resume")
async def api_resume_auction(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auctioneer", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await resume_auction(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/select-player")
async def api_select_player(
    tournament_id: int,
    payload: SelectPlayerRequest,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auctioneer", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await select_player_for_auction(db, tournament_id, current_user, player_id=payload.player_id)


@router.post("/auction/{tournament_id}/next-player")
async def api_next_player(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auctioneer", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await select_player_for_auction(db, tournament_id, current_user, player_id=None)


@router.post("/auction/{tournament_id}/bid")
async def api_place_bid(
    tournament_id: int,
    payload: BidPlaceRequest,
    request: Request,
    current_user: User = Depends(
        require_roles(
            "super_admin", "tournament_admin", "auctioneer", "auction_operator", "team_bidder", "team_owner"
        )
    ),
    db: Session = Depends(get_db),
):
    check_rate_limit(f"bid:{current_user.id}", settings.RATE_LIMIT_BID_PER_SEC, 1)
    return await place_bid(
        db,
        tournament_id,
        current_user,
        requested_team_id=payload.team_id,
        requested_amount=payload.amount,
        client_request_id=payload.client_request_id,
    )


@router.post("/auction/{tournament_id}/sold")
async def api_mark_sold(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auctioneer", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await mark_player_sold(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/unsold")
async def api_mark_unsold(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auctioneer", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await mark_player_unsold(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/undo")
async def api_undo_action(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "auction_operator")),
    db: Session = Depends(get_db),
):
    return await undo_last_action(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/overlay")
async def api_update_overlay(
    tournament_id: int,
    payload: OverlayUpdateRequest,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin", "broadcast_operator", "auction_operator")),
    db: Session = Depends(get_db),
):
    valid_overlays = {"intro", "live", "sold", "unsold", "team", "summary"}
    if payload.active_overlay not in valid_overlays:
        raise HTTPException(status_code=400, detail=f"Overlay must be one of {sorted(valid_overlays)}")
    session = get_or_create_session(db, tournament_id)
    session.active_overlay = payload.active_overlay
    session.overlay_team_id = payload.overlay_team_id
    db.commit()
    state = build_auction_state(db, tournament_id)
    await ws_manager.broadcast(tournament_id, "overlay.updated", state)
    return state


@ws_router.websocket("/ws/auction/{tournament_id}")
async def auction_websocket(websocket: WebSocket, tournament_id: int):
    await ws_manager.connect(tournament_id, websocket)
    db = SessionLocal()
    try:
        initial_state = build_auction_state(db, tournament_id)
    finally:
        db.close()

    await websocket.send_json({"event": "state.sync", "data": initial_state})

    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text('{"event":"pong"}')
            elif msg == "sync":
                db_sync = SessionLocal()
                try:
                    fresh = build_auction_state(db_sync, tournament_id)
                finally:
                    db_sync.close()
                await websocket.send_json({"event": "state.sync", "data": fresh})
    except WebSocketDisconnect:
        await ws_manager.disconnect(tournament_id, websocket)
    except Exception:
        await ws_manager.disconnect(tournament_id, websocket)
