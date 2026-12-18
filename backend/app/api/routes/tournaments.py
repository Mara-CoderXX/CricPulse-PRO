from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, get_current_user_optional, require_roles
from app.api.routes.subscriptions import require_active_subscription
from app.core.database import get_db
from app.models.auth import User
from app.models.auction import AuctionResult, AuctionSession
from app.models.player import Player
from app.models.team import Team
from app.models.tenant import Organisation
from app.models.tournament import AuctionSetting, PlayerCategory, Tournament, TournamentAdmin
from app.schemas.schemas import (
    AuctionSettingsUpdate,
    CategoryCreate,
    TournamentCreate,
    TournamentUpdate,
)
from app.services.entitlements import (
    assert_tournament_in_org,
    check_usage_limit,
    evaluate_organisation_entitlements,
    get_current_organisation,
    require_feature,
)
from app.services.utils import log_audit

router = APIRouter(prefix="/tournaments", tags=["Tournaments"])


def serialize_tournament(t: Tournament, db: Session) -> dict:
    s = t.auction_settings
    return {
        "id": t.id,
        "name": t.name,
        "short_name": t.short_name,
        "season": t.season,
        "city": t.city,
        "venue": t.venue,
        "start_date": t.start_date.isoformat() if t.start_date else None,
        "end_date": t.end_date.isoformat() if t.end_date else None,
        "status": t.status,
        "description": t.description,
        "logo_url": t.logo_url,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "auction_settings": {
            "initial_purse": float(s.initial_purse) if s else 10000000,
            "min_squad_size": s.min_squad_size if s else 11,
            "max_squad_size": s.max_squad_size if s else 18,
            "base_bid_increment": float(s.base_bid_increment) if s else 50000,
            "bid_increments_json": s.bid_increments_json if s else [],
            "countdown_seconds": s.countdown_seconds if s else 30,
            "reset_countdown_on_bid": s.reset_countdown_on_bid if s else True,
            "allow_rtm": s.allow_rtm if s else False,
            "currency_symbol": s.currency_symbol if s else "₹",
        },
        "categories": [
            {
                "id": c.id,
                "name": c.name,
                "code": c.code,
                "base_price": float(c.base_price),
                "min_per_team": c.min_per_team,
                "max_per_team": c.max_per_team,
                "color": c.color,
                "sort_order": c.sort_order,
            }
            for c in sorted(t.categories, key=lambda x: x.sort_order)
        ],
    }


@router.get("")
def list_tournaments(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    q = db.query(Tournament)
    if current_user:
        from app.services.entitlements import resolve_user_organisation
        try:
            org = resolve_user_organisation(db, current_user)
            q = q.filter(Tournament.organisation_id == org.id)
        except HTTPException:
            q = q.filter(Tournament.is_public == True)
    else:
        q = q.filter(Tournament.is_public == True)
    items = q.order_by(Tournament.id.desc()).all()
    return [serialize_tournament(t, db) for t in items]


@router.get("/{tournament_id}")
def get_tournament(
    tournament_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    t = db.query(Tournament).filter(Tournament.id == tournament_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Tournament not found")
    if current_user:
        from app.services.entitlements import resolve_user_organisation
        try:
            org = resolve_user_organisation(db, current_user)
            if t.organisation_id is not None and t.organisation_id != org.id:
                raise HTTPException(status_code=403, detail="Cross-organisation access denied")
        except HTTPException as exc:
            if exc.status_code == 403 and not t.is_public:
                raise
    elif not t.is_public:
        raise HTTPException(status_code=403, detail="Tournament is private")
    return serialize_tournament(t, db)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_tournament(
    payload: TournamentCreate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "tournament_admin")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("core_tournament")),
    db: Session = Depends(get_db),
):
    require_active_subscription(db, current_user)
    check_usage_limit(db, org.id, "active_tournaments", proposed_increment=1)
    check_usage_limit(db, org.id, "total_tournaments", proposed_increment=1)
    ent = evaluate_organisation_entitlements(db, org.id)
    if ent["usage"]["active_tournaments"] >= 1 and "multi_tournament" not in ent["enabled_features"]:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail={
                "code": "FEATURE_NOT_ENTITLED",
                "message": "Multiple active tournaments require the Multi-Tournament Management feature or League+ edition.",
                "required_feature": "multi_tournament",
            },
        )
    t = Tournament(
        organisation_id=org.id,
        name=payload.name,
        short_name=payload.short_name,
        season=payload.season,
        city=payload.city,
        venue=payload.venue,
        start_date=payload.start_date,
        end_date=payload.end_date,
        status=payload.status,
        description=payload.description,
        created_by=current_user.id,
    )
    db.add(t)
    db.flush()

    db.add(TournamentAdmin(tournament_id=t.id, user_id=current_user.id))
    db.add(
        AuctionSetting(
            tournament_id=t.id,
            initial_purse=payload.initial_purse,
            min_squad_size=payload.min_squad_size,
            max_squad_size=payload.max_squad_size,
            base_bid_increment=payload.base_bid_increment,
            countdown_seconds=payload.countdown_seconds,
        )
    )
    db.add(
        AuctionSession(
            tournament_id=t.id,
            name=f"{t.short_name} Auction",
            status="idle",
            countdown_remaining=payload.countdown_seconds,
            countdown_total=payload.countdown_seconds,
        )
    )
    log_audit(db, "tournament.created", "tournament", t.id, user_id=current_user.id, tournament_id=t.id, ip_address=get_client_ip(request))
    db.execute(func.count(Tournament.id))  # ensure flush
    # Also stamp organisation_id on the audit log
    from app.models.system import AuditLog
    last_log = db.query(AuditLog).order_by(AuditLog.id.desc()).first()
    if last_log:
        last_log.organisation_id = org.id
    db.commit()
    db.refresh(t)
    return serialize_tournament(t, db)


@router.patch("/{tournament_id}")
def update_tournament(
    tournament_id: int,
    payload: TournamentUpdate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "tournament_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    t = assert_tournament_in_org(db, tournament_id, org.id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    log_audit(db, "tournament.updated", "tournament", t.id, user_id=current_user.id, tournament_id=t.id, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(t)
    return serialize_tournament(t, db)


@router.patch("/{tournament_id}/settings")
def update_auction_settings(
    tournament_id: int,
    payload: AuctionSettingsUpdate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "tournament_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    s = db.query(AuctionSetting).filter(AuctionSetting.tournament_id == tournament_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Tournament settings not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(s, k, v)

    # Sync purse on teams that haven't spent anything yet if initial_purse changed
    if payload.initial_purse is not None:
        teams = db.query(Team).filter(Team.tournament_id == tournament_id, Team.spent_purse == 0).all()
        for team in teams:
            team.initial_purse = payload.initial_purse
            team.remaining_purse = payload.initial_purse

    log_audit(db, "auction_settings.updated", "tournament", tournament_id, user_id=current_user.id, tournament_id=tournament_id, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(s)
    return {"message": "Auction settings updated", "initial_purse": float(s.initial_purse), "countdown_seconds": s.countdown_seconds}


@router.post("/{tournament_id}/categories", status_code=status.HTTP_201_CREATED)
def create_category(
    tournament_id: int,
    payload: CategoryCreate,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "tournament_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    t = assert_tournament_in_org(db, tournament_id, org.id)
    existing = db.query(PlayerCategory).filter(
        PlayerCategory.tournament_id == tournament_id,
        PlayerCategory.code == payload.code.upper(),
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail="Category code already exists in tournament")
    cat = PlayerCategory(
        tournament_id=tournament_id,
        name=payload.name,
        code=payload.code.upper(),
        base_price=payload.base_price,
        min_per_team=payload.min_per_team,
        max_per_team=payload.max_per_team,
        color=payload.color,
        sort_order=payload.sort_order,
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return {
        "id": cat.id,
        "name": cat.name,
        "code": cat.code,
        "base_price": float(cat.base_price),
        "color": cat.color,
    }


@router.get("/{tournament_id}/dashboard-summary")
def get_dashboard_summary(
    tournament_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    t = db.query(Tournament).filter(Tournament.id == tournament_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Tournament not found")
    if current_user:
        from app.services.entitlements import resolve_user_organisation
        try:
            org = resolve_user_organisation(db, current_user)
            if t.organisation_id is not None and t.organisation_id != org.id:
                raise HTTPException(status_code=403, detail="Cross-organisation access denied")
        except HTTPException as exc:
            if exc.status_code == 403:
                raise

    total_teams = db.query(Team).filter(Team.tournament_id == tournament_id).count()
    approved_teams = db.query(Team).filter(Team.tournament_id == tournament_id, Team.status == "approved").count()
    pending_teams = db.query(Team).filter(Team.tournament_id == tournament_id, Team.status == "pending").count()

    total_players = db.query(Player).filter(Player.tournament_id == tournament_id).count()
    approved_players = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status.in_(["approved", "queued", "on_auction", "sold", "unsold"])).count()
    pending_players = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status == "pending").count()
    sold_players = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status == "sold").count()
    unsold_players = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status == "unsold").count()
    remaining_players = db.query(Player).filter(Player.tournament_id == tournament_id, Player.status.in_(["approved", "queued", "on_auction"])).count()

    total_spent = db.query(func.coalesce(func.sum(Team.spent_purse), 0)).filter(
        Team.tournament_id == tournament_id, Team.status == "approved"
    ).scalar()

    session = db.query(AuctionSession).filter(AuctionSession.tournament_id == tournament_id).order_by(AuctionSession.id.desc()).first()

    return {
        "tournament_id": tournament_id,
        "tournament_name": t.name,
        "total_teams": total_teams,
        "approved_teams": approved_teams,
        "pending_teams": pending_teams,
        "total_players": total_players,
        "approved_players": approved_players,
        "pending_players": pending_players,
        "sold_players": sold_players,
        "unsold_players": unsold_players,
        "remaining_players": remaining_players,
        "total_auction_spending": float(total_spent or 0),
        "auction_status": session.status if session else "idle",
        "session_id": session.id if session else None,
    }
