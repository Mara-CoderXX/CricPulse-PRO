from decimal import Decimal
from typing import Optional
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_client_ip, get_current_user, require_roles
from app.core.database import get_db
from app.core.rate_limit import rate_limiter
from app.models.auction import AuctionResult, TeamSquad
from app.models.auth import User
from app.models.commercial import Addon, AddonFeature, Edition, EditionFeature, Feature
from app.models.match import BallEvent, Match, MatchInnings
from app.models.operations import Sponsor, SponsorPlacement, TournamentFinancialEntry
from app.models.player import Player
from app.models.seller import SalesInquiry, SellerAdmin
from app.models.team import Team
from app.models.tournament import Tournament
from app.services.email_service import send_sales_inquiry_emails, snapshot_email_config
from app.services.entitlements import (
    assert_tournament_in_org,
    evaluate_organisation_entitlements,
    get_current_organisation,
    require_feature,
)
from app.services.utils import log_audit, to_decimal

router = APIRouter(tags=["Public Tournament, Buyers Catalogue, Analytics, Sponsorship & Finance"])


class SalesInquiryRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=4, max_length=255)
    organisation_name: str = Field(..., min_length=2, max_length=180)
    organisation_type: str = "local_organiser"
    interested_package: Optional[str] = None
    notes: Optional[str] = Field(None, max_length=1000)


@router.get("/public/catalogue")
def get_public_buyers_catalogue(db: Session = Depends(get_db)):
    """Public read-only view of seller-configured active editions, add-ons, and features for /buyers."""
    editions = (
        db.query(Edition)
        .options(joinedload(Edition.edition_features).joinedload(EditionFeature.feature))
        .filter(Edition.is_active_for_purchase == True)
        .order_by(Edition.sort_order.asc())
        .all()
    )
    addons = (
        db.query(Addon)
        .options(joinedload(Addon.addon_features).joinedload(AddonFeature.feature))
        .filter(Addon.is_active == True)
        .order_by(Addon.id.asc())
        .all()
    )
    features = (
        db.query(Feature)
        .filter(Feature.is_active == True, Feature.is_retired == False)
        .order_by(Feature.id.asc())
        .all()
    )
    return {
        "editions": [
            {
                "code": e.code,
                "name": e.name,
                "description": e.description,
                "customer_description": e.customer_description,
                "monthly_price_inr": float(e.monthly_price_inr),
                "annual_price_inr": float(e.annual_price_inr),
                "price_tag_label": e.price_tag_label,
                "trial_days": e.trial_days if e.trial_enabled else 0,
                "trial_enabled": e.trial_enabled,
                "trial_claim_note": e.trial_claim_note if e.trial_enabled else None,
                "support_level": e.support_level,
                "limits": e.limits_json or {},
                "feature_keys": sorted([ef.feature.key for ef in e.edition_features if ef.feature and ef.feature.is_active]),
            }
            for e in editions
        ],
        "addons": [
            {
                "code": a.code,
                "name": a.name,
                "description": a.description,
                "monthly_price_inr": float(a.monthly_price_inr),
                "annual_price_inr": float(a.annual_price_inr),
                "one_time_price_inr": float(a.one_time_price_inr),
                "billing_type": a.billing_type,
                "dependencies": a.dependencies_json or [],
                "feature_keys": sorted([af.feature.key for af in a.addon_features if af.feature]),
            }
            for a in addons
        ],
        "features": [
            {
                "key": f.key,
                "name": f.name,
                "description": f.description,
                "category": f.category,
                "dependencies": f.dependencies_json or [],
            }
            for f in features
        ],
    }


@router.post("/public/sales-inquiry", status_code=201)
def submit_sales_inquiry(
    payload: SalesInquiryRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"sales_inquiry:{ip}", 10, 60)
    ref = f"INQ-{uuid.uuid4().hex[:8].upper()}"
    inquiry = SalesInquiry(
        reference_id=ref,
        full_name=payload.full_name,
        email=payload.email,
        organisation_name=payload.organisation_name,
        organisation_type=payload.organisation_type,
        interested_package=payload.interested_package,
        notes=payload.notes,
        status="new",
    )
    db.add(inquiry)
    log_audit(
        db,
        action="buyers.sales_inquiry",
        entity_type="sales_inquiry",
        entity_id=ref,
        details={
            "organisation_name": payload.organisation_name,
            "organisation_type": payload.organisation_type,
            "interested_package": payload.interested_package,
        },
        ip_address=ip,
    )
    db.commit()
    seller_emails = [
        s.email for s in db.query(SellerAdmin).filter(SellerAdmin.is_active == True).all() if s.email
    ]
    email_cfg = snapshot_email_config(db)
    background_tasks.add_task(
        send_sales_inquiry_emails,
        payload.email,
        payload.full_name,
        ref,
        payload.organisation_name,
        payload.organisation_type,
        payload.interested_package,
        payload.notes,
        seller_emails,
        email_cfg,
    )
    return {
        "reference_id": ref,
        "status": "received",
        "message": "Your demonstration & quotation request has been recorded. Our onboarding team will reach out with a tailored package setup.",
    }


class SponsorCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    tier: str = Field("associate", pattern="^(title|powered_by|associate|kit)$")
    logo_url: Optional[str] = None
    website_url: Optional[str] = None
    contact_name: Optional[str] = None
    contact_email: Optional[str] = None
    amount_inr: float = Field(0, ge=0)


class PlacementCreateRequest(BaseModel):
    slot: str = Field(..., pattern="^(scoreboard_banner|broadcast_bug|jersey|perimeter_board|stream_overlay)$")
    impressions_count: int = Field(0, ge=0)
    notes: Optional[str] = None


class FinancialEntryRequest(BaseModel):
    entry_type: str = Field(..., pattern="^(income|expense)$")
    category: str = Field("other", max_length=60)
    description: str = Field(..., min_length=2, max_length=300)
    amount_inr: float = Field(..., gt=0)
    reference_no: Optional[str] = Field(None, max_length=100)


# ======================== PUBLIC TOURNAMENT PAGE ========================
@router.get("/public/tournaments/{tournament_id}")
def get_public_tournament_portal(tournament_id: int, db: Session = Depends(get_db)):
    tournament = db.query(Tournament).filter(Tournament.id == tournament_id).first()
    if not tournament or not tournament.is_public:
        raise HTTPException(status_code=404, detail="Public tournament page is unavailable or disabled")

    teams = db.query(Team).filter(Team.tournament_id == tournament_id).order_by(Team.name.asc()).all()
    matches = (
        db.query(Match)
        .filter(Match.tournament_id == tournament_id)
        .order_by(Match.match_number.asc())
        .all()
    )
    match_ids = [m.id for m in matches]
    innings_rows = (
        db.query(MatchInnings)
        .filter(MatchInnings.match_id.in_(match_ids))
        .order_by(MatchInnings.innings_number.asc())
        .all()
        if match_ids
        else []
    )
    innings_by_match: dict[int, list] = {}
    for inn in innings_rows:
        innings_by_match.setdefault(inn.match_id, []).append(inn)

    players = (
        db.query(Player)
        .filter(Player.tournament_id == tournament_id, Player.status.in_(["approved", "queued", "sold"]))
        .order_by(Player.full_name.asc())
        .limit(200)
        .all()
    )
    results = (
        db.query(AuctionResult)
        .filter(AuctionResult.tournament_id == tournament_id, AuctionResult.is_undone == False)
        .order_by(AuctionResult.id.desc())
        .limit(100)
        .all()
    )
    player_map = {p.id: p for p in players}

    team_map = {t.id: t for t in teams}
    squad_counts = {}
    for sq in db.query(TeamSquad).filter(TeamSquad.tournament_id == tournament_id).all():
        squad_counts[sq.team_id] = squad_counts.get(sq.team_id, 0) + 1
    # Compute points table strictly from completed matches
    pts = {
        t.id: {"team_id": t.id, "team_name": t.name, "short_name": t.short_name, "played": 0, "won": 0, "lost": 0, "tied": 0, "points": 0}
        for t in teams
    }
    for m in matches:
        if m.status != "completed":
            continue
        for tid in (m.team_a_id, m.team_b_id):
            if tid in pts:
                pts[tid]["played"] += 1
        if m.winner_team_id is None:
            for tid in (m.team_a_id, m.team_b_id):
                if tid in pts:
                    pts[tid]["tied"] += 1
                    pts[tid]["points"] += 1
        elif m.winner_team_id in pts:
            pts[m.winner_team_id]["won"] += 1
            pts[m.winner_team_id]["points"] += 2
            loser = m.team_b_id if m.winner_team_id == m.team_a_id else m.team_a_id
            if loser in pts:
                pts[loser]["lost"] += 1

    points_table = sorted(pts.values(), key=lambda x: (-x["points"], -x["won"], x["team_name"]))

    org_ent = evaluate_organisation_entitlements(db, tournament.organisation_id)
    org_feats = set(org_ent.get("enabled_features", []))
    module_flags = {
        "bidding": "auction_engine" in org_feats,
        "match": "live_scoring" in org_feats,
        "broadcast": "broadcast_studio" in org_feats,
    }

    return {
        "module_flags": module_flags,
        "tournament": {
            "id": tournament.id,
            "name": tournament.name,
            "short_name": tournament.short_name,
            "season": tournament.season,
            "city": tournament.city,
            "venue": tournament.venue,
            "tournament_format": tournament.tournament_format,
            "status": tournament.status,
            "description": tournament.description,
            "logo_url": tournament.logo_url,
            "start_date": tournament.start_date.isoformat() if tournament.start_date else None,
            "end_date": tournament.end_date.isoformat() if tournament.end_date else None,
        },
        "teams": [
            {
                "id": t.id,
                "name": t.name,
                "short_name": t.short_name,
                "logo_url": t.logo_url,
                "primary_color": t.primary_color,
                "squad_count": squad_counts.get(t.id, 0),
                "remaining_purse": float(t.remaining_purse),
            }
            for t in teams
        ],
        "matches": [
            {
                "id": m.id,
                "match_number": m.match_number,
                "title": m.match_title,
                "venue": m.venue,
                "status": m.status,
                "result_summary": m.result_summary,
                "team_a": team_map[m.team_a_id].short_name if m.team_a_id in team_map else f"Team {m.team_a_id}",
                "team_b": team_map[m.team_b_id].short_name if m.team_b_id in team_map else f"Team {m.team_b_id}",
                "innings": [
                    {
                        "innings_number": inn.innings_number,
                        "batting_team_id": inn.batting_team_id,
                        "total_runs": inn.runs,
                        "wickets": inn.wickets,
                        "overs_display": f"{inn.balls_bowled // 6}.{inn.balls_bowled % 6}",
                    }
                    for inn in innings_by_match.get(m.id, [])
                ],
            }
            for m in matches
        ],
        "points_table": points_table,
        "players": [
            {
                "id": p.id,
                "player_code": p.player_code,
                "full_name": p.full_name,
                "primary_role": p.primary_role,
                "city": p.city,
                "photo_url": p.photo_url,
                "auction_status": p.status,
                "base_price": float(p.base_price) if p.base_price is not None else None,
            }
            for p in players
        ],
        "auction_results": [
            {
                "player_name": player_map[r.player_id].full_name if r.player_id in player_map else f"Player #{r.player_id}",
                "status": r.status,
                "sold_price": float(r.final_price) if r.final_price else 0,
                "team_name": team_map[r.winning_team_id].name if r.winning_team_id and r.winning_team_id in team_map else None,
            }
            for r in results
        ],
    }


# ======================== PLAYER ANALYTICS ========================
@router.get("/tournaments/{tournament_id}/analytics")
def get_tournament_player_analytics(
    tournament_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    _ent: dict = Depends(require_feature("player_analytics")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    assert_tournament_in_org(db, tournament_id, org.id)

    matches = db.query(Match).filter(Match.tournament_id == tournament_id).all()
    match_ids = [m.id for m in matches]
    ball_events = (
        db.query(BallEvent)
        .filter(BallEvent.match_id.in_(match_ids), BallEvent.is_undone == False)
        .all()
        if match_ids
        else []
    )
    matches_with_balls = len({b.match_id for b in ball_events})

    players = {
        p.id: p
        for p in db.query(Player).filter(Player.tournament_id == tournament_id).all()
    }
    stats = {}

    def _ensure_stat(pid: int) -> dict:
        if pid not in stats:
            p = players.get(pid)
            stats[pid] = {
                "player_id": pid,
                "full_name": p.full_name if p else f"Player #{pid}",
                "primary_role": p.primary_role if p else "unknown",
                "balls_faced": 0,
                "runs_scored": 0,
                "fours": 0,
                "sixes": 0,
                "balls_bowled": 0,
                "runs_conceded": 0,
                "wickets": 0,
            }
        return stats[pid]

    for b in ball_events:
        if b.batsman_id:
            st = _ensure_stat(b.batsman_id)
            if b.extra_type != "wide":
                st["balls_faced"] += 1
            st["runs_scored"] += b.runs_off_bat
            if b.runs_off_bat == 4:
                st["fours"] += 1
            elif b.runs_off_bat == 6:
                st["sixes"] += 1
        if b.bowler_id:
            bst = _ensure_stat(b.bowler_id)
            if b.extra_type not in {"wide", "noball"}:
                bst["balls_bowled"] += 1
            if b.extra_type not in {"bye", "legbye"}:
                bst["runs_conceded"] += b.runs_off_bat + b.extra_runs
            if b.is_wicket:
                bst["wickets"] += 1

    leaderboard = []
    for row in stats.values():
        bf = row["balls_faced"]
        bb = row["balls_bowled"]
        row["strike_rate"] = round((row["runs_scored"] / bf) * 100, 2) if bf > 0 else None
        row["economy"] = round((row["runs_conceded"] / (bb / 6)), 2) if bb > 0 else None
        leaderboard.append(row)

    leaderboard.sort(key=lambda r: (-r["runs_scored"], -r["wickets"], r["full_name"]))
    limitation_notice = None
    if len(matches) == 0 or matches_with_balls == 0:
        limitation_notice = "No recorded ball-by-ball scoring events exist for this tournament yet. Statistics reflect verified ball events only."
    elif matches_with_balls < len(matches):
        limitation_notice = f"Ball-by-ball data is available for {matches_with_balls} of {len(matches)} match(es); remaining matches have not been scored yet."

    return {
        "tournament_id": tournament_id,
        "data_completeness": {
            "matches_total": len(matches),
            "matches_with_ball_data": matches_with_balls,
            "ball_events_count": len(ball_events),
            "is_complete": len(matches) > 0 and matches_with_balls == len(matches),
            "limitation_notice": limitation_notice,
        },
        "player_stats": leaderboard,
    }


# ======================== SPONSORSHIP MANAGER ========================
@router.get("/tournaments/{tournament_id}/sponsors")
def list_sponsors(
    tournament_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    _ent: dict = Depends(require_feature("sponsor_manager")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    assert_tournament_in_org(db, tournament_id, org.id)
    sponsors = db.query(Sponsor).filter(Sponsor.organisation_id == org.id, Sponsor.tournament_id == tournament_id).order_by(Sponsor.id.desc()).all()
    placements = db.query(SponsorPlacement).filter(SponsorPlacement.organisation_id == org.id).all()
    pl_by_sp: dict[int, list] = {}
    for pl in placements:
        pl_by_sp.setdefault(pl.sponsor_id, []).append(
            {"id": pl.id, "slot": pl.slot, "impressions_count": pl.impressions_count, "notes": pl.notes}
        )
    return [
        {
            "id": s.id,
            "name": s.name,
            "tier": s.tier,
            "logo_url": s.logo_url,
            "website_url": s.website_url,
            "contact_name": s.contact_name,
            "contact_email": s.contact_email,
            "amount_inr": float(Decimal(s.amount_paise) / Decimal(100)),
            "is_active": s.is_active,
            "placements": pl_by_sp.get(s.id, []),
        }
        for s in sponsors
    ]


@router.post("/tournaments/{tournament_id}/sponsors", status_code=201)
def create_sponsor(
    tournament_id: int,
    payload: SponsorCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    _ent: dict = Depends(require_feature("sponsor_manager")),
    db: Session = Depends(get_db),
):
    role_name = current_user.role.name if current_user.role else ""
    if role_name not in {"super_admin", "org_admin", "tournament_admin", "operator"}:
        raise HTTPException(status_code=403, detail="Administrator role required to manage sponsors")
    org = get_current_organisation(request, current_user, db)
    assert_tournament_in_org(db, tournament_id, org.id)

    amount_paise = int((to_decimal(payload.amount_inr) * Decimal(100)).quantize(Decimal("1")))
    sp = Sponsor(
        organisation_id=org.id,
        tournament_id=tournament_id,
        name=payload.name.strip(),
        tier=payload.tier,
        logo_url=payload.logo_url,
        website_url=payload.website_url,
        contact_name=payload.contact_name,
        contact_email=payload.contact_email,
        amount_paise=amount_paise,
    )
    db.add(sp)
    log_audit(db, action="sponsor.created", entity_type="sponsor", entity_id=payload.name, user_id=current_user.id, details={"tier": payload.tier}, ip_address=get_client_ip(request), organisation_id=org.id)
    db.commit()
    db.refresh(sp)
    return {"id": sp.id, "name": sp.name, "tier": sp.tier, "amount_inr": float(Decimal(sp.amount_paise) / Decimal(100))}


@router.post("/tournaments/{tournament_id}/sponsors/{sponsor_id}/placements", status_code=201)
def add_sponsor_placement(
    tournament_id: int,
    sponsor_id: int,
    payload: PlacementCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    _ent: dict = Depends(require_feature("sponsor_manager")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    assert_tournament_in_org(db, tournament_id, org.id)
    sp = db.query(Sponsor).filter(Sponsor.id == sponsor_id, Sponsor.organisation_id == org.id, Sponsor.tournament_id == tournament_id).first()
    if not sp:
        raise HTTPException(status_code=404, detail="Sponsor not found")
    pl = SponsorPlacement(
        organisation_id=org.id,
        sponsor_id=sp.id,
        slot=payload.slot,
        impressions_count=payload.impressions_count,
        notes=payload.notes,
    )
    db.add(pl)
    db.commit()
    db.refresh(pl)
    return {"id": pl.id, "slot": pl.slot, "impressions_count": pl.impressions_count}


# ======================== FINANCIAL SUITE ========================
@router.get("/tournaments/{tournament_id}/finance")
def get_tournament_finance(
    tournament_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    _ent: dict = Depends(require_feature("financial_suite")),
    db: Session = Depends(get_db),
):
    role_name = current_user.role.name if current_user.role else ""
    if role_name not in {"super_admin", "org_admin", "tournament_admin", "operator"}:
        raise HTTPException(status_code=403, detail="Administrator role required for tournament finance")
    org = get_current_organisation(request, current_user, db)
    assert_tournament_in_org(db, tournament_id, org.id)

    entries = (
        db.query(TournamentFinancialEntry)
        .filter(TournamentFinancialEntry.organisation_id == org.id, TournamentFinancialEntry.tournament_id == tournament_id)
        .order_by(TournamentFinancialEntry.id.desc())
        .all()
    )
    sponsors = db.query(Sponsor).filter(Sponsor.organisation_id == org.id, Sponsor.tournament_id == tournament_id, Sponsor.is_active == True).all()

    total_income_paise = sum(e.amount_paise for e in entries if e.entry_type == "income")
    total_expense_paise = sum(e.amount_paise for e in entries if e.entry_type == "expense")
    sponsor_commit_paise = sum(s.amount_paise for s in sponsors)
    net_paise = total_income_paise - total_expense_paise

    return {
        "summary": {
            "total_income_inr": float(Decimal(total_income_paise) / Decimal(100)),
            "total_expense_inr": float(Decimal(total_expense_paise) / Decimal(100)),
            "net_balance_inr": float(Decimal(net_paise) / Decimal(100)),
            "sponsor_commitments_inr": float(Decimal(sponsor_commit_paise) / Decimal(100)),
        },
        "entries": [
            {
                "id": e.id,
                "entry_type": e.entry_type,
                "category": e.category,
                "description": e.description,
                "amount_inr": float(Decimal(e.amount_paise) / Decimal(100)),
                "reference_no": e.reference_no,
                "created_at": e.created_at.isoformat(),
            }
            for e in entries
        ],
    }


@router.post("/tournaments/{tournament_id}/finance", status_code=201)
def create_financial_entry(
    tournament_id: int,
    payload: FinancialEntryRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    _ent: dict = Depends(require_feature("financial_suite")),
    db: Session = Depends(get_db),
):
    role_name = current_user.role.name if current_user.role else ""
    if role_name not in {"super_admin", "org_admin", "tournament_admin", "operator"}:
        raise HTTPException(status_code=403, detail="Administrator role required for tournament finance")
    org = get_current_organisation(request, current_user, db)
    assert_tournament_in_org(db, tournament_id, org.id)

    amount_paise = int((to_decimal(payload.amount_inr) * Decimal(100)).quantize(Decimal("1")))
    entry = TournamentFinancialEntry(
        organisation_id=org.id,
        tournament_id=tournament_id,
        entry_type=payload.entry_type,
        category=payload.category,
        description=payload.description.strip(),
        amount_paise=amount_paise,
        reference_no=payload.reference_no,
        created_by_user_id=current_user.id,
    )
    db.add(entry)
    log_audit(
        db,
        action="finance.entry_created",
        entity_type="financial_entry",
        entity_id=tournament_id,
        user_id=current_user.id,
        details={"entry_type": payload.entry_type, "category": payload.category, "amount_paise": amount_paise},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    db.refresh(entry)
    return {
        "id": entry.id,
        "entry_type": entry.entry_type,
        "category": entry.category,
        "description": entry.description,
        "amount_inr": float(Decimal(entry.amount_paise) / Decimal(100)),
    }
