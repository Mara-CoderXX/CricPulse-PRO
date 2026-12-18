import csv
from datetime import date, datetime, timedelta, timezone
import io
import secrets
from typing import List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, get_current_user_optional, require_roles
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import rate_limiter
from app.core.security import hash_password
from app.models.auth import Role, User
from app.models.player import Player, PlayerRegistration, PlayerRegistrationLink
from app.models.team import Team
from app.models.tournament import PlayerCategory, Tournament
from app.schemas.schemas import ApprovalDecision, PlayerRegisterRequest, PlayerUpdateRequest
from app.services.email_service import send_transactional_email
from app.services.entitlements import assert_tournament_in_org, check_usage_limit, resolve_user_organisation
from app.services.utils import (
    create_notification,
    generate_qr_code,
    log_audit,
    read_upload_bounded,
    sanitize_csv_cell,
    save_uploaded_file,
    to_decimal,
)

router = APIRouter(prefix="/players", tags=["Players"])
settings = get_settings()


def serialize_player(p: Player, db: Session, include_pii: bool = False) -> dict:
    cat = db.query(PlayerCategory).filter(PlayerCategory.id == p.category_id).first() if p.category_id else None
    sold_team = db.query(Team).filter(Team.id == p.sold_team_id).first() if p.sold_team_id else None
    reg = db.query(PlayerRegistration).filter(PlayerRegistration.player_id == p.id).order_by(PlayerRegistration.id.desc()).first()
    return {
        "id": p.id,
        "tournament_id": p.tournament_id,
        "user_id": p.user_id if include_pii else None,
        "player_code": p.player_code,
        "registration_code": reg.registration_code if reg else None,
        "full_name": p.full_name,
        "photo_url": p.photo_url,
        "date_of_birth": p.date_of_birth.isoformat() if (include_pii and p.date_of_birth) else None,
        "mobile": p.mobile if include_pii else "",
        "email": p.email if include_pii else "",
        "city": p.city,
        "batting_style": p.batting_style,
        "bowling_style": p.bowling_style,
        "primary_role": p.primary_role,
        "classification": p.classification,
        "playing_experience": p.playing_experience,
        "previous_teams": p.previous_teams,
        "stats_json": p.stats_json or {},
        "achievements": p.achievements,
        "preferred_category": p.preferred_category,
        "category_id": p.category_id,
        "category_name": cat.name if cat else None,
        "category_code": cat.code if cat else None,
        "category_color": cat.color if cat else "#00D4FF",
        "base_price": float(p.base_price),
        "sold_price": float(p.sold_price) if p.sold_price is not None else None,
        "sold_team_id": p.sold_team_id,
        "sold_team_name": sold_team.name if sold_team else None,
        "sold_team_short": sold_team.short_name if sold_team else None,
        "status": p.status,
        "qr_code_path": p.qr_code_path,
        "duplicate_of_player_id": reg.duplicate_of_player_id if reg else None,
        "correction_note": reg.correction_note if reg else None,
        "created_at": p.created_at.isoformat() if p.created_at else None,
    }


class RegistrationLinkCreate(BaseModel):
    tournament_id: int
    label: str = Field("Open Player Trials QR", min_length=2, max_length=120)
    expires_in_hours: Optional[int] = Field(168, ge=1, le=8760)
    max_submissions: Optional[int] = Field(None, ge=1, le=10000)
    required_fields: List[str] = Field(default_factory=lambda: ["full_name", "mobile", "email", "city", "primary_role"])


class PlayerQrSubmitRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    date_of_birth: Optional[date] = None
    mobile: str = Field(..., min_length=6, max_length=30)
    email: str = Field(..., min_length=4, max_length=255)
    city: str = Field(..., min_length=2, max_length=120)
    batting_style: str = "Right-hand bat"
    bowling_style: str = "Right-arm medium"
    primary_role: str = "Batsman"
    classification: str = "District"
    playing_experience: Optional[str] = None
    previous_teams: Optional[str] = None
    achievements: Optional[str] = None
    preferred_category: Optional[str] = None
    photo_url: Optional[str] = None


def _validate_active_qr_link(link: Optional[PlayerRegistrationLink], db: Session) -> Tournament:
    if not link or not link.is_active or link.revoked_at is not None:
        raise HTTPException(status_code=404, detail="Registration link is invalid or has been revoked")
    now = datetime.now(timezone.utc)
    if link.expires_at:
        exp = link.expires_at.replace(tzinfo=timezone.utc) if link.expires_at.tzinfo is None else link.expires_at
        if exp <= now:
            raise HTTPException(status_code=410, detail="This player registration link has expired")
    if link.max_submissions is not None and link.submissions_count >= link.max_submissions:
        raise HTTPException(status_code=409, detail="Maximum registration limit reached for this QR link")
    t = db.query(Tournament).filter(Tournament.id == link.tournament_id).first()
    if not t or t.status in {"completed", "closed", "cancelled"}:
        raise HTTPException(status_code=409, detail="Registrations are closed for this tournament")
    return t


@router.get("/registration-links")
def list_registration_links(
    tournament_id: Optional[int] = None,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    q = db.query(PlayerRegistrationLink).filter(PlayerRegistrationLink.organisation_id == org.id)
    if tournament_id:
        assert_tournament_in_org(db, tournament_id, org.id)
        q = q.filter(PlayerRegistrationLink.tournament_id == tournament_id)
    rows = q.order_by(PlayerRegistrationLink.id.desc()).all()
    return [
        {
            "id": r.id,
            "tournament_id": r.tournament_id,
            "token": r.token,
            "label": r.label,
            "is_active": r.is_active,
            "expires_at": r.expires_at.isoformat() if r.expires_at else None,
            "revoked_at": r.revoked_at.isoformat() if r.revoked_at else None,
            "max_submissions": r.max_submissions,
            "submissions_count": r.submissions_count,
            "required_fields": r.required_fields_json or [],
            "qr_code_path": r.qr_code_path,
            "registration_url": f"/register/player?token={r.token}",
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/registration-links", status_code=status.HTTP_201_CREATED)
def create_registration_link(
    payload: RegistrationLinkCreate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    assert_tournament_in_org(db, payload.tournament_id, org.id)
    tok = secrets.token_urlsafe(24)
    exp = datetime.now(timezone.utc) + timedelta(hours=payload.expires_in_hours) if payload.expires_in_hours else None
    reg_url = f"{str(request.base_url).rstrip('/')}/register/player?token={tok}"
    qr_path = generate_qr_code(reg_url, f"reg_link_{tok[:12]}")

    link = PlayerRegistrationLink(
        organisation_id=org.id,
        tournament_id=payload.tournament_id,
        token=tok,
        label=payload.label.strip(),
        is_active=True,
        expires_at=exp,
        max_submissions=payload.max_submissions,
        required_fields_json=payload.required_fields,
        qr_code_path=qr_path,
        created_by_user_id=current_user.id,
    )
    db.add(link)
    log_audit(db, "player_qr_link.created", "player_registration_link", tok[:12], user_id=current_user.id, tournament_id=payload.tournament_id, ip_address=get_client_ip(request), organisation_id=org.id)
    db.commit()
    db.refresh(link)
    return {
        "id": link.id,
        "tournament_id": link.tournament_id,
        "token": link.token,
        "label": link.label,
        "expires_at": link.expires_at.isoformat() if link.expires_at else None,
        "max_submissions": link.max_submissions,
        "required_fields": link.required_fields_json,
        "qr_code_path": link.qr_code_path,
        "registration_url": f"/register/player?token={link.token}",
    }


@router.post("/registration-links/{link_id}/revoke")
def revoke_registration_link(
    link_id: int,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    link = db.query(PlayerRegistrationLink).filter(PlayerRegistrationLink.id == link_id, PlayerRegistrationLink.organisation_id == org.id).first()
    if not link:
        raise HTTPException(status_code=404, detail="Registration link not found")
    link.is_active = False
    link.revoked_at = datetime.now(timezone.utc)
    log_audit(db, "player_qr_link.revoked", "player_registration_link", link.id, user_id=current_user.id, tournament_id=link.tournament_id, ip_address=get_client_ip(request), organisation_id=org.id)
    db.commit()
    return {"id": link.id, "is_active": False}


@router.get("/registration-stats")
def get_registration_stats(
    tournament_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    assert_tournament_in_org(db, tournament_id, org.id)
    rows = db.query(Player).filter(Player.tournament_id == tournament_id).all()
    counts = {"total": len(rows), "pending": 0, "under_review": 0, "correction_requested": 0, "approved": 0, "rejected": 0, "withdrawn": 0}
    for p in rows:
        key = "approved" if p.status in {"approved", "queued", "on_auction", "sold", "unsold"} else p.status
        if key in counts:
            counts[key] += 1
    return counts


@router.get("/qr-info/{token}")
def get_qr_registration_info(token: str, db: Session = Depends(get_db)):
    link = db.query(PlayerRegistrationLink).filter(PlayerRegistrationLink.token == token).first()
    t = _validate_active_qr_link(link, db)
    from app.models.tenant import Organisation

    org = db.query(Organisation).filter(Organisation.id == link.organisation_id).first()
    return {
        "label": link.label,
        "tournament_name": t.name,
        "season": t.season,
        "city": t.city,
        "organisation_name": org.name if org else "Tournament Organiser",
        "required_fields": link.required_fields_json or [],
        "expires_at": link.expires_at.isoformat() if link.expires_at else None,
        "remaining_slots": (link.max_submissions - link.submissions_count) if link.max_submissions is not None else None,
    }


@router.post("/register-qr/{token}", status_code=status.HTTP_201_CREATED)
def register_player_via_qr(
    token: str,
    payload: PlayerQrSubmitRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"player_qr_reg:{ip}", 10, 60)

    link = db.query(PlayerRegistrationLink).filter(PlayerRegistrationLink.token == token).first()
    tournament = _validate_active_qr_link(link, db)

    # Validate organiser-configured required fields
    data_dict = payload.model_dump()
    missing_req = [f for f in (link.required_fields_json or []) if not data_dict.get(f)]
    if missing_req:
        raise HTTPException(status_code=400, detail=f"Required field(s) missing: {', '.join(missing_req)}")

    if tournament.organisation_id is not None:
        check_usage_limit(db, tournament.organisation_id, "players_per_tournament", tournament_id=tournament.id, proposed_increment=1)

    email_clean = payload.email.strip().lower()
    dup_email = db.query(Player).filter(Player.tournament_id == tournament.id, Player.email == email_clean).first()
    if dup_email:
        raise HTTPException(status_code=409, detail="A player with this email is already registered in this tournament")

    # Potential duplicate detection using combination of normalized name + (mobile or date_of_birth), NEVER name alone
    norm_name = " ".join(payload.full_name.strip().lower().split())
    clean_mobile = "".join(ch for ch in payload.mobile if ch.isdigit())[-10:]
    potential_dup_id = None
    existing_players = db.query(Player).filter(Player.tournament_id == tournament.id).all()
    for ep in existing_players:
        ep_name = " ".join((ep.full_name or "").lower().split())
        ep_mob = "".join(ch for ch in (ep.mobile or "") if ch.isdigit())[-10:]
        same_mobile = bool(clean_mobile and ep_mob and clean_mobile == ep_mob)
        same_dob = bool(payload.date_of_birth and ep.date_of_birth and payload.date_of_birth == ep.date_of_birth)
        if ep_name == norm_name and (same_mobile or same_dob):
            potential_dup_id = ep.id
            break

    count = db.query(Player).filter(Player.tournament_id == tournament.id).count() + 1
    prefix = tournament.short_name.replace(" ", "").upper()[:4]
    player_code = f"{prefix}-P{count:03d}"
    while db.query(Player).filter(Player.player_code == player_code).first():
        count += 1
        player_code = f"{prefix}-P{count:03d}"
    reg_code = f"REG-P-{tournament.id}-{count:03d}"
    qr_path = generate_qr_code(f"PLAYER|{player_code}|{payload.full_name}|{reg_code}", f"player_{player_code}")

    cat = None
    if payload.preferred_category:
        cat = db.query(PlayerCategory).filter(PlayerCategory.tournament_id == tournament.id, PlayerCategory.code == payload.preferred_category.upper()).first()

    # Self-registered players strictly start as 'pending' and cannot auto-enter auction queue!
    player = Player(
        tournament_id=tournament.id,
        user_id=None,
        player_code=player_code,
        full_name=payload.full_name.strip(),
        photo_url=payload.photo_url,
        date_of_birth=payload.date_of_birth,
        mobile=payload.mobile.strip(),
        email=email_clean,
        city=payload.city.strip(),
        batting_style=payload.batting_style,
        bowling_style=payload.bowling_style,
        primary_role=payload.primary_role,
        classification=payload.classification,
        playing_experience=payload.playing_experience,
        previous_teams=payload.previous_teams,
        achievements=payload.achievements,
        preferred_category=payload.preferred_category,
        category_id=cat.id if cat else None,
        base_price=float(cat.base_price) if cat else 100000.0,
        status="pending",
        qr_code_path=qr_path,
    )
    db.add(player)
    db.flush()

    db.add(
        PlayerRegistration(
            player_id=player.id,
            tournament_id=tournament.id,
            registration_link_id=link.id,
            registration_code=reg_code,
            duplicate_of_player_id=potential_dup_id,
            status="pending",
        )
    )
    link.submissions_count += 1
    log_audit(db, "player.qr_registered", "player", player.id, tournament_id=tournament.id, details={"duplicate_flagged": potential_dup_id is not None}, ip_address=ip, organisation_id=tournament.organisation_id)
    db.commit()
    db.refresh(player)
    return {
        "registration_code": reg_code,
        "player_code": player.player_code,
        "full_name": player.full_name,
        "status": player.status,
        "duplicate_flagged": potential_dup_id is not None,
    }


@router.get("")
def list_players(
    tournament_id: Optional[int] = None,
    status_filter: Optional[str] = None,
    role_filter: Optional[str] = None,
    search: Optional[str] = None,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    q = db.query(Player).join(Tournament, Tournament.id == Player.tournament_id)
    if current_user:
        try:
            org = resolve_user_organisation(db, current_user)
            q = q.filter(Tournament.organisation_id == org.id)
        except HTTPException:
            q = q.filter(Tournament.is_public == True)
    else:
        q = q.filter(Tournament.is_public == True)
    if tournament_id:
        q = q.filter(Player.tournament_id == tournament_id)
    if status_filter:
        q = q.filter(Player.status == status_filter)
    if role_filter:
        q = q.filter(Player.primary_role == role_filter)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(Player.full_name.ilike(term) | Player.player_code.ilike(term) | Player.city.ilike(term))
    players = q.order_by(Player.id.asc()).all()
    can_view_pii = bool(current_user and current_user.role and current_user.role.name in {"super_admin", "org_admin", "operator", "registration_manager"})
    return [serialize_player(p, db, include_pii=can_view_pii) for p in players]


@router.get("/export-csv")
def export_players_csv(
    tournament_id: Optional[int] = None,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    q = db.query(Player).join(Tournament, Tournament.id == Player.tournament_id).filter(Tournament.organisation_id == org.id)
    if tournament_id:
        assert_tournament_in_org(db, tournament_id, org.id)
        q = q.filter(Player.tournament_id == tournament_id)
    players = q.order_by(Player.id.asc()).all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "player_code", "full_name", "email", "mobile", "city",
        "primary_role", "batting_style", "bowling_style", "classification",
        "base_price", "sold_price", "status",
    ])
    for p in players:
        writer.writerow([
            sanitize_csv_cell(p.player_code),
            sanitize_csv_cell(p.full_name),
            sanitize_csv_cell(p.email),
            sanitize_csv_cell(p.mobile),
            sanitize_csv_cell(p.city),
            sanitize_csv_cell(p.primary_role),
            sanitize_csv_cell(p.batting_style),
            sanitize_csv_cell(p.bowling_style),
            sanitize_csv_cell(p.classification),
            float(p.base_price),
            float(p.sold_price) if p.sold_price else "",
            sanitize_csv_cell(p.status),
        ])

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=players_export.csv"},
    )


@router.get("/{player_id}")
def get_player(
    player_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    p = db.query(Player).filter(Player.id == player_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Player not found")
    tourney = db.query(Tournament).filter(Tournament.id == p.tournament_id).first()
    if current_user:
        org = resolve_user_organisation(db, current_user)
        if tourney and tourney.organisation_id is not None and tourney.organisation_id != org.id:
            raise HTTPException(status_code=403, detail="Cross-organisation access denied")
    elif tourney and not tourney.is_public:
        raise HTTPException(status_code=403, detail="Tournament is private")
    can_view_pii = bool(
        current_user
        and current_user.role
        and (
            current_user.role.name in {"super_admin", "org_admin", "operator", "registration_manager"}
            or p.user_id == current_user.id
        )
    )
    return serialize_player(p, db, include_pii=can_view_pii)


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_player(
    payload: PlayerRegisterRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    tournament = db.query(Tournament).filter(Tournament.id == payload.tournament_id).first()
    if not tournament:
        raise HTTPException(status_code=404, detail="Tournament not found")

    if tournament.organisation_id is not None:
        check_usage_limit(db, tournament.organisation_id, "players_per_tournament", tournament_id=tournament.id, proposed_increment=1)

    dup = db.query(Player).filter(
        Player.tournament_id == payload.tournament_id,
        Player.email == payload.email.lower(),
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail="A player with this email is already registered in this tournament")

    player_user_id = current_user.id if current_user and current_user.role.name == "player" else None
    if not player_user_id:
        existing_user = db.query(User).filter(User.email == payload.email.lower()).first()
        if existing_user:
            player_user_id = existing_user.id
        elif payload.password:
            player_role = db.query(Role).filter(Role.name == "player").first()
            base_uname = payload.email.split("@")[0].lower()
            uname = base_uname
            suffix = 1
            while db.query(User).filter(User.username == uname).first():
                uname = f"{base_uname}{suffix}"
                suffix += 1
            new_user = User(
                email=payload.email.lower(),
                username=uname,
                full_name=payload.full_name,
                phone=payload.mobile,
                hashed_password=hash_password(payload.password),
                role_id=player_role.id,
                is_active=True,
                is_verified=True,
            )
            db.add(new_user)
            db.flush()
            player_user_id = new_user.id

    count = db.query(Player).filter(Player.tournament_id == payload.tournament_id).count() + 1
    prefix = tournament.short_name.replace(" ", "").upper()[:4]
    player_code = f"{prefix}-P{count:03d}"
    while db.query(Player).filter(Player.player_code == player_code).first():
        count += 1
        player_code = f"{prefix}-P{count:03d}"

    reg_code = f"REG-P-{payload.tournament_id}-{count:03d}"
    qr_path = generate_qr_code(f"PLAYER|{player_code}|{payload.full_name}|{reg_code}", f"player_{player_code}")

    cat = None
    if payload.preferred_category:
        cat = db.query(PlayerCategory).filter(
            PlayerCategory.tournament_id == payload.tournament_id,
            PlayerCategory.code == payload.preferred_category.upper(),
        ).first()

    player = Player(
        tournament_id=payload.tournament_id,
        user_id=player_user_id,
        player_code=player_code,
        full_name=payload.full_name.strip(),
        photo_url=payload.photo_url,
        date_of_birth=payload.date_of_birth,
        mobile=payload.mobile,
        email=payload.email.lower(),
        city=payload.city,
        batting_style=payload.batting_style,
        bowling_style=payload.bowling_style,
        primary_role=payload.primary_role,
        classification=payload.classification,
        playing_experience=payload.playing_experience,
        previous_teams=payload.previous_teams,
        stats_json=payload.stats_json.model_dump(),
        achievements=payload.achievements,
        preferred_category=payload.preferred_category,
        category_id=cat.id if cat else None,
        base_price=float(cat.base_price) if cat else 100000.0,
        status="pending",
        qr_code_path=qr_path,
    )
    db.add(player)
    db.flush()

    db.add(
        PlayerRegistration(
            player_id=player.id,
            tournament_id=payload.tournament_id,
            registration_code=reg_code,
            status="pending",
        )
    )
    log_audit(db, "player.registered", "player", player.id, user_id=player_user_id, tournament_id=payload.tournament_id, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(player)
    return serialize_player(player, db, include_pii=True)


@router.post("/{player_id}/decision")
def review_player(
    player_id: int,
    payload: ApprovalDecision,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    player = db.query(Player).filter(Player.id == player_id).first()
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    org = resolve_user_organisation(db, current_user)
    assert_tournament_in_org(db, player.tournament_id, org.id)

    if payload.category_id is not None:
        player.category_id = payload.category_id
    if payload.base_price is not None:
        player.base_price = payload.base_price

    if payload.decision not in {"pending", "under_review", "correction_requested", "approved", "rejected", "withdrawn"}:
        raise HTTPException(status_code=400, detail="Invalid player registration status decision")

    player.status = payload.decision

    reg = db.query(PlayerRegistration).filter(PlayerRegistration.player_id == player.id).order_by(PlayerRegistration.id.desc()).first()
    if reg:
        reg.status = payload.decision
        reg.verification_notes = payload.reason
        if payload.decision == "correction_requested":
            reg.correction_note = payload.reason
        reg.reviewed_by = current_user.id
        reg.reviewed_at = datetime.now(timezone.utc)

    if player.user_id:
        if payload.decision == "approved":
            create_notification(
                db,
                user_id=player.user_id,
                tournament_id=player.tournament_id,
                title="Player Registration Approved",
                message=f"Congratulations! Your registration ({player.player_code}) is approved with base price ₹{int(player.base_price):,}.",
                category="success",
                link="/player",
            )
        else:
            create_notification(
                db,
                user_id=player.user_id,
                tournament_id=player.tournament_id,
                title="Player Registration Rejected",
                message=f"Your registration was rejected. Reason: {payload.reason or 'Not specified'}",
                category="error",
                link="/player",
            )

    log_audit(
        db,
        f"player.{payload.decision}",
        "player",
        player.id,
        user_id=current_user.id,
        tournament_id=player.tournament_id,
        details={"base_price": float(player.base_price), "reason": payload.reason},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(player)
    if player.email:
        send_transactional_email(
            player.email,
            f"Player Registration {payload.decision.title()}: {player.full_name}",
            f"<p>Your registration ({player.player_code}) has been <strong>{payload.decision}</strong>. Base Price: ₹{int(player.base_price):,}.</p>",
            db=db,
        )
    return serialize_player(player, db, include_pii=True)


@router.patch("/{player_id}")
def update_player(
    player_id: int,
    payload: PlayerUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    player = db.query(Player).filter(Player.id == player_id).first()
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    role_name = current_user.role.name
    if role_name not in {"super_admin", "operator"} and player.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorised to edit this player")

    updates = payload.model_dump(exclude_unset=True)
    # Players cannot self-assign base_price or category
    if role_name == "player":
        updates.pop("base_price", None)
        updates.pop("category_id", None)

    for k, v in updates.items():
        setattr(player, k, v)
    db.commit()
    db.refresh(player)
    return serialize_player(player, db, include_pii=True)


@router.post("/{player_id}/photo")
async def upload_player_photo(
    player_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    player = db.query(Player).filter(Player.id == player_id).first()
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    role_name = current_user.role.name
    if role_name not in {"super_admin", "operator"} and player.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorised")
    url = await save_uploaded_file(file, "players", allow_pdf=False)
    player.photo_url = url
    db.commit()
    return {"photo_url": url}


@router.post("/import-csv")
async def import_players_csv(
    tournament_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    tournament = assert_tournament_in_org(db, tournament_id, org.id)

    raw_bytes = await read_upload_bounded(file, settings.MAX_CSV_UPLOAD_BYTES)
    raw = raw_bytes.decode("utf-8-sig")
    rows_list = list(csv.DictReader(io.StringIO(raw)))
    if tournament.organisation_id is not None and rows_list:
        check_usage_limit(db, tournament.organisation_id, "players_per_tournament", tournament_id=tournament_id, proposed_increment=len(rows_list))
    imported = 0
    skipped = 0
    count = db.query(Player).filter(Player.tournament_id == tournament_id).count()
    prefix = tournament.short_name.replace(" ", "").upper()[:4]

    for row in rows_list:
        email = (row.get("email") or "").strip().lower()
        full_name = (row.get("full_name") or "").strip()
        if not email or not full_name:
            skipped += 1
            continue
        if db.query(Player).filter(Player.tournament_id == tournament_id, Player.email == email).first():
            skipped += 1
            continue
        count += 1
        player_code = f"{prefix}-P{count:03d}"
        reg_code = f"REG-P-{tournament_id}-{count:03d}"
        qr_path = generate_qr_code(f"PLAYER|{player_code}|{full_name}", f"player_{player_code}")
        p = Player(
            tournament_id=tournament_id,
            player_code=player_code,
            full_name=full_name,
            mobile=(row.get("mobile") or "+91-9000000000").strip(),
            email=email,
            city=(row.get("city") or tournament.city).strip(),
            batting_style=(row.get("batting_style") or "Right-hand bat").strip(),
            bowling_style=(row.get("bowling_style") or "Right-arm medium").strip(),
            primary_role=(row.get("primary_role") or "Batsman").strip(),
            classification=(row.get("classification") or "District").strip(),
            base_price=to_decimal(row.get("base_price") or 100000),
            status="approved",
            qr_code_path=qr_path,
        )
        db.add(p)
        db.flush()
        db.add(PlayerRegistration(player_id=p.id, tournament_id=tournament_id, registration_code=reg_code, status="approved", reviewed_by=current_user.id, reviewed_at=datetime.now(timezone.utc)))
        imported += 1

    db.commit()
    return {"imported": imported, "skipped": skipped}
