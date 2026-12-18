from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.api.deps import (
    authenticate_websocket,
    check_rate_limit,
    get_current_user,
    get_current_user_optional,
    get_user_permissions,
    require_roles,
)
from app.api.routes.subscriptions import require_active_subscription
from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.models.auth import User
from app.models.auction import AuctionQueue
from app.models.player import Player
from app.models.tenant import Organisation
from app.schemas.schemas import (
    BidPlaceRequest,
    OverlayUpdateRequest,
    QueueBuildRequest,
    SelectPlayerRequest,
)
from app.services.entitlements import (
    assert_tournament_in_org,
    evaluate_organisation_entitlements,
    get_current_organisation,
    require_feature,
    resolve_user_organisation,
)
from app.services.auction_engine import (
    build_auction_state,
    ensure_countdown_running,
    get_or_create_session,
    mark_player_sold,
    mark_player_unsold,
    pause_auction,
    place_bid,
    resume_auction,
    sanitize_public_auction_state,
    select_player_for_auction,
    start_auction,
    undo_last_action,
)
from app.services.ws_manager import ws_manager

router = APIRouter(tags=["Live Auction"])
ws_router = APIRouter(tags=["Live Auction WebSocket"])
settings = get_settings()


@router.get("/auction/{tournament_id}/state")
def get_auction_state(
    tournament_id: int,
    current_user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    if current_user:
        org = resolve_user_organisation(db, current_user)
        assert_tournament_in_org(db, tournament_id, org.id)
        from app.services.entitlements import evaluate_organisation_entitlements

        ent = evaluate_organisation_entitlements(db, org.id)
        if "auction_engine" not in ent.get("enabled_features", []):
            raise HTTPException(
                status_code=403,
                detail="Auction/Bidding module is not enabled in your organisation's commercial package.",
            )
        return build_auction_state(db, tournament_id)

    state = build_auction_state(db, tournament_id)
    return sanitize_public_auction_state(state)


@router.post("/auction/{tournament_id}/queue/build")
async def build_auction_queue(
    tournament_id: int,
    payload: QueueBuildRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "tournament_admin")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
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

    session.event_seq = (session.event_seq or 0) + 1
    db.commit()
    state = build_auction_state(db, tournament_id)
    await ws_manager.broadcast(tournament_id, "queue.updated", state, public_data=sanitize_public_auction_state(state))
    return {"added": added, "state": state}


@router.post("/auction/{tournament_id}/start")
async def api_start_auction(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer", "tournament_admin")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    require_active_subscription(db, current_user)
    return await start_auction(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/pause")
async def api_pause_auction(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    return await pause_auction(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/resume")
async def api_resume_auction(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    return await resume_auction(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/select-player")
async def api_select_player(
    tournament_id: int,
    payload: SelectPlayerRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    return await select_player_for_auction(db, tournament_id, current_user, player_id=payload.player_id)


@router.post("/auction/{tournament_id}/next-player")
async def api_next_player(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    return await select_player_for_auction(db, tournament_id, current_user, player_id=None)


@router.post("/auction/{tournament_id}/bid")
async def api_place_bid(
    tournament_id: int,
    payload: BidPlaceRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer", "team")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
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
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    return await mark_player_sold(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/unsold")
async def api_mark_unsold(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    return await mark_player_unsold(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/undo")
async def api_undo_action(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "auction_operator", "auctioneer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("auction_engine")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    return await undo_last_action(db, tournament_id, current_user)


@router.post("/auction/{tournament_id}/overlay")
async def api_update_overlay(
    tournament_id: int,
    payload: OverlayUpdateRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "broadcast_operator")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("obs_integration")),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    valid_overlays = {"intro", "live", "sold", "unsold", "team", "summary"}
    if payload.active_overlay not in valid_overlays:
        raise HTTPException(status_code=400, detail=f"Overlay must be one of {sorted(valid_overlays)}")
    session = get_or_create_session(db, tournament_id)
    session.active_overlay = payload.active_overlay
    session.overlay_team_id = payload.overlay_team_id
    session.event_seq = (session.event_seq or 0) + 1
    if payload.active_overlay == "live" and session.status == "live" and session.current_player_id:
        ensure_countdown_running(tournament_id)
    db.commit()
    state = build_auction_state(db, tournament_id)
    await ws_manager.broadcast(tournament_id, "overlay.updated", state, public_data=sanitize_public_auction_state(state))
    return state


async def _run_auction_ws_loop(websocket: WebSocket, tournament_id: int, channel: str, public_only: bool) -> None:
    try:
        db = SessionLocal()
        try:
            initial_state = build_auction_state(db, tournament_id)
        finally:
            db.close()
    except HTTPException:
        await websocket.close(code=4404, reason="Tournament not found")
        return

    accepted = await ws_manager.connect(tournament_id, websocket, channel=channel)
    if not accepted:
        await websocket.close(code=1013, reason="Room connection limit reached")
        return

    try:
        payload = sanitize_public_auction_state(initial_state) if public_only else initial_state
        await websocket.send_json({"event": "state.sync", "data": payload})

        while True:
            msg = await websocket.receive_text()
            if len(msg.encode("utf-8")) > settings.MAX_WS_MESSAGE_BYTES:
                await websocket.close(code=1009, reason="Message too large")
                break
            if msg == "ping":
                await websocket.send_text('{"event":"pong"}')
            elif msg == "sync":
                db_sync = SessionLocal()
                try:
                    fresh = build_auction_state(db_sync, tournament_id)
                finally:
                    db_sync.close()
                sync_payload = sanitize_public_auction_state(fresh) if public_only else fresh
                await websocket.send_json({"event": "state.sync", "data": sync_payload})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await ws_manager.disconnect(tournament_id, websocket, channel=channel)


@ws_router.websocket("/ws/auction/{tournament_id}")
async def auction_websocket(websocket: WebSocket, tournament_id: int):
    db = SessionLocal()
    try:
        user = authenticate_websocket(websocket, db)
        if not user:
            await websocket.close(code=4401, reason="Authentication required")
            return
        perms = get_user_permissions(user, db)
        if "*" not in perms and "auction.view" not in perms:
            await websocket.close(code=4403, reason="Insufficient permissions")
            return
        try:
            org = resolve_user_organisation(db, user)
            assert_tournament_in_org(db, tournament_id, org.id)
        except HTTPException:
            await websocket.close(code=4403, reason="Cross-organisation access denied")
            return
    finally:
        db.close()

    await _run_auction_ws_loop(websocket, tournament_id, channel="auction", public_only=False)


@ws_router.websocket("/ws/public/auction/{tournament_id}")
async def public_auction_websocket(websocket: WebSocket, tournament_id: int):
    """Sanitized read-only WebSocket for Stadium Projector Display and OBS Studio browser sources."""
    await _run_auction_ws_loop(websocket, tournament_id, channel="public_auction", public_only=True)
