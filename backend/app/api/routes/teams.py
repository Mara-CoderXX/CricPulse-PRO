from datetime import datetime, timedelta, timezone
import secrets
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Request, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, get_current_user_optional, require_roles
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import create_access_token, hash_password, hash_token
from app.models.auth import Role, User, UserSession
from app.models.auction import PurseTransaction, TeamSquad
from app.models.player import Player
from app.models.team import Team, TeamBidder, TeamBidderPass, TeamMember
from app.models.tenant import OrganisationMember
from app.models.tournament import AuctionSetting, Tournament
from app.schemas.schemas import (
    ApprovalDecision,
    BidderNominateRequest,
    TeamRegisterRequest,
    TeamUpdateRequest,
)
from app.services.email_service import send_bidder_pass_email, send_transactional_email, snapshot_email_config
from app.services.entitlements import assert_tournament_in_org, check_usage_limit, resolve_user_organisation
from app.services.utils import create_notification, generate_qr_code, log_audit, save_uploaded_file, to_decimal

router = APIRouter(prefix="/teams", tags=["Teams"])


def serialize_team(t: Team, db: Session, include_squad: bool = False, include_pii: bool = False) -> dict:
    bidders = db.query(TeamBidder).filter(TeamBidder.team_id == t.id).all() if include_pii else []
    data = {
        "id": t.id,
        "tournament_id": t.tournament_id,
        "team_code": t.team_code,
        "registration_code": t.registration_code,
        "name": t.name,
        "short_name": t.short_name,
        "logo_url": t.logo_url,
        "primary_color": t.primary_color,
        "secondary_color": t.secondary_color,
        "owner_user_id": t.owner_user_id if include_pii else None,
        "owner_name": t.owner_name,
        "owner_phone": t.owner_phone if include_pii else "",
        "owner_email": t.owner_email if include_pii else "",
        "city": t.city,
        "representative_name": t.representative_name,
        "representative_phone": t.representative_phone if include_pii else None,
        "documents_json": (t.documents_json or []) if include_pii else [],
        "qr_code_path": t.qr_code_path,
        "status": t.status,
        "rejection_reason": t.rejection_reason,
        "initial_purse": float(t.initial_purse),
        "spent_purse": float(t.spent_purse),
        "remaining_purse": float(t.remaining_purse),
        "players_count": t.players_count,
        "bidders": [
            {
                "id": b.id,
                "user_id": b.user_id,
                "bidder_name": b.bidder_name,
                "email": b.email,
                "phone": b.phone,
                "is_active": b.is_active,
            }
            for b in bidders
        ],
        "created_at": t.created_at.isoformat() if t.created_at else None,
    }
    if include_squad:
        squad_rows = db.query(TeamSquad).filter(TeamSquad.team_id == t.id).order_by(TeamSquad.acquired_at.desc()).all()
        squad = []
        for s in squad_rows:
            p = db.query(Player).filter(Player.id == s.player_id).first()
            if p:
                squad.append({
                    "squad_id": s.id,
                    "player_id": p.id,
                    "player_code": p.player_code,
                    "full_name": p.full_name,
                    "photo_url": p.photo_url,
                    "primary_role": p.primary_role,
                    "classification": p.classification,
                    "base_price": float(p.base_price),
                    "purchase_price": float(s.purchase_price),
                    "acquired_at": s.acquired_at.isoformat(),
                })
        data["squad"] = squad
    return data


@router.get("")
def list_teams(
    tournament_id: Optional[int] = None,
    status_filter: Optional[str] = None,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    q = db.query(Team).join(Tournament, Tournament.id == Team.tournament_id)
    if current_user:
        try:
            org = resolve_user_organisation(db, current_user)
            q = q.filter(Tournament.organisation_id == org.id)
        except HTTPException:
            q = q.filter(Tournament.is_public == True)
    else:
        q = q.filter(Tournament.is_public == True)
    if tournament_id:
        q = q.filter(Team.tournament_id == tournament_id)
    if status_filter:
        q = q.filter(Team.status == status_filter)
    teams = q.order_by(Team.id.asc()).all()
    can_view_pii = bool(current_user and current_user.role and current_user.role.name in {"super_admin", "org_admin", "operator", "registration_manager", "team"})
    return [serialize_team(t, db, include_squad=True, include_pii=can_view_pii) for t in teams]


@router.get("/{team_id}")
def get_team(
    team_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    t = db.query(Team).filter(Team.id == team_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Team not found")
    tourney = db.query(Tournament).filter(Tournament.id == t.tournament_id).first()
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
            or t.owner_user_id == current_user.id
        )
    )
    data = serialize_team(t, db, include_squad=True, include_pii=can_view_pii)
    if can_view_pii:
        txs = (
            db.query(PurseTransaction)
            .filter(PurseTransaction.team_id == t.id)
            .order_by(PurseTransaction.created_at.desc())
            .all()
        )
        data["purse_transactions"] = [
            {
                "id": tx.id,
                "transaction_type": tx.transaction_type,
                "amount": float(tx.amount),
                "balance_before": float(tx.balance_before),
                "balance_after": float(tx.balance_after),
                "description": tx.description,
                "created_at": tx.created_at.isoformat(),
            }
            for tx in txs
        ]
    else:
        data["purse_transactions"] = []
    return data


class BidderPassCreateRequest(BaseModel):
    authorised_bidder_name: str = Field(..., min_length=2, max_length=150)
    authorised_email: str = Field(..., min_length=4, max_length=255)
    authorised_phone: Optional[str] = None
    expires_in_hours: int = Field(72, ge=1, le=720)


class BidderPassActivateRequest(BaseModel):
    pass_code: str = Field(..., min_length=4, max_length=60)
    activation_token: str = Field(..., min_length=8, max_length=128)
    password: str = Field(..., min_length=8, max_length=128)


@router.post("/bidder-passes/activate")
def activate_bidder_pass(payload: BidderPassActivateRequest, request: Request, db: Session = Depends(get_db)):
    pass_row = db.query(TeamBidderPass).filter(TeamBidderPass.pass_code == payload.pass_code.strip().upper()).first()
    if not pass_row or pass_row.status == "revoked" or pass_row.revoked_at is not None:
        raise HTTPException(status_code=403, detail="Bidder pass is invalid or has been revoked")
    if pass_row.status == "activated":
        raise HTTPException(status_code=409, detail="Bidder pass has already been activated")
    now = datetime.now(timezone.utc)
    exp = pass_row.expires_at.replace(tzinfo=timezone.utc) if pass_row.expires_at.tzinfo is None else pass_row.expires_at
    if exp <= now:
        raise HTTPException(status_code=410, detail="Bidder pass activation window has expired")
    if hash_token(payload.activation_token.strip()) != pass_row.activation_token_hash:
        raise HTTPException(status_code=403, detail="Invalid bidder pass activation token")

    team = db.query(Team).filter(Team.id == pass_row.team_id).first()
    if not team or team.status != "approved":
        raise HTTPException(status_code=403, detail="Team must be approved before activating a bidder pass")

    email_clean = pass_row.authorised_email.lower()
    user = db.query(User).filter(User.email == email_clean).first()
    team_role = db.query(Role).filter(Role.name == "team").first()
    if not user:
        uname = f"bidder_{team.short_name.lower()}_{pass_row.bidder_number}_{secrets.token_hex(2)}"
        user = User(
            email=email_clean,
            username=uname,
            full_name=pass_row.authorised_bidder_name,
            phone=pass_row.authorised_phone,
            hashed_password=hash_password(payload.password),
            role_id=team_role.id,
            is_active=True,
            is_verified=True,
        )
        db.add(user)
        db.flush()
    else:
        user.hashed_password = hash_password(payload.password)
        user.is_active = True

    if not db.query(OrganisationMember).filter(OrganisationMember.organisation_id == pass_row.organisation_id, OrganisationMember.user_id == user.id).first():
        db.add(OrganisationMember(organisation_id=pass_row.organisation_id, user_id=user.id, role_id=user.role_id, is_default=True, is_active=True))

    bidder = db.query(TeamBidder).filter(TeamBidder.team_id == team.id, TeamBidder.user_id == user.id).first()
    if not bidder:
        db.add(TeamBidder(team_id=team.id, user_id=user.id, bidder_name=pass_row.authorised_bidder_name, email=email_clean, phone=pass_row.authorised_phone, is_active=True))
    else:
        bidder.is_active = True

    pass_row.status = "activated"
    pass_row.activated_at = now
    pass_row.activated_user_id = user.id

    tok, jti, tok_exp = create_access_token(user.id, "team", ["auction.bid", "team.manage"], audience="customer")
    db.add(UserSession(user_id=user.id, jti=jti, expires_at=tok_exp, ip_address=get_client_ip(request)))
    log_audit(db, "bidder_pass.activated", "team_bidder_pass", pass_row.id, user_id=user.id, tournament_id=pass_row.tournament_id, organisation_id=pass_row.organisation_id)
    db.commit()
    return {"access_token": tok, "team_id": team.id, "team_name": team.name, "pass_code": pass_row.pass_code, "bidder_number": pass_row.bidder_number}


@router.post("/bidder-passes/{pass_id}/revoke")
def revoke_bidder_pass(
    pass_id: int,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "registration_manager", "operator")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    pass_row = db.query(TeamBidderPass).filter(TeamBidderPass.id == pass_id, TeamBidderPass.organisation_id == org.id).first()
    if not pass_row:
        raise HTTPException(status_code=404, detail="Bidder pass not found")
    pass_row.status = "revoked"
    pass_row.revoked_at = datetime.now(timezone.utc)
    if pass_row.activated_user_id:
        db.query(TeamBidder).filter(TeamBidder.team_id == pass_row.team_id, TeamBidder.user_id == pass_row.activated_user_id).update({"is_active": False})
    log_audit(db, "bidder_pass.revoked", "team_bidder_pass", pass_row.id, user_id=current_user.id, tournament_id=pass_row.tournament_id, ip_address=get_client_ip(request), organisation_id=org.id)
    db.commit()
    return {"id": pass_row.id, "status": "revoked"}


@router.get("/{team_id}/bidder-passes")
def list_team_bidder_passes(
    team_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "registration_manager", "operator")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    rows = db.query(TeamBidderPass).filter(TeamBidderPass.team_id == team_id, TeamBidderPass.organisation_id == org.id).order_by(TeamBidderPass.id.desc()).all()
    return [
        {
            "id": r.id,
            "pass_code": r.pass_code,
            "bidder_number": r.bidder_number,
            "authorised_bidder_name": r.authorised_bidder_name,
            "authorised_email": r.authorised_email,
            "authorised_phone": r.authorised_phone,
            "status": r.status,
            "expires_at": r.expires_at.isoformat(),
            "activated_at": r.activated_at.isoformat() if r.activated_at else None,
            "revoked_at": r.revoked_at.isoformat() if r.revoked_at else None,
        }
        for r in rows
    ]


@router.post("/{team_id}/bidder-passes", status_code=status.HTTP_201_CREATED)
def issue_team_bidder_pass(
    team_id: int,
    payload: BidderPassCreateRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "registration_manager", "operator")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    assert_tournament_in_org(db, team.tournament_id, org.id)
    tournament = db.query(Tournament).filter(Tournament.id == team.tournament_id).first()

    # Revoke any previously unactivated issued passes for the same email to keep one clean invite
    db.query(TeamBidderPass).filter(
        TeamBidderPass.team_id == team.id,
        TeamBidderPass.authorised_email == payload.authorised_email.strip().lower(),
        TeamBidderPass.status == "issued",
    ).update({"status": "revoked", "revoked_at": datetime.now(timezone.utc)})

    num = db.query(TeamBidderPass).filter(TeamBidderPass.team_id == team.id).count() + 1
    pass_code = f"BP-{team.short_name[:4].upper()}-{team.id:02d}{num:02d}-{secrets.token_hex(2).upper()}"
    activation_token = secrets.token_urlsafe(18)
    now = datetime.now(timezone.utc)
    exp = now + timedelta(hours=payload.expires_in_hours)

    p = TeamBidderPass(
        organisation_id=org.id,
        tournament_id=team.tournament_id,
        team_id=team.id,
        pass_code=pass_code,
        bidder_number=num,
        authorised_bidder_name=payload.authorised_bidder_name.strip(),
        authorised_email=payload.authorised_email.strip().lower(),
        authorised_phone=payload.authorised_phone,
        activation_token_hash=hash_token(activation_token),
        status="issued",
        expires_at=exp,
        created_by_user_id=current_user.id,
    )
    db.add(p)
    log_audit(db, "bidder_pass.issued", "team_bidder_pass", pass_code, user_id=current_user.id, tournament_id=team.tournament_id, ip_address=get_client_ip(request), organisation_id=org.id)
    db.commit()
    db.refresh(p)
    email_cfg = snapshot_email_config(db)
    background_tasks.add_task(
        send_bidder_pass_email,
        p.authorised_email,
        p.authorised_bidder_name,
        team.name,
        tournament.name if tournament else "Tournament",
        pass_code,
        activation_token,
        p.bidder_number,
        p.expires_at.isoformat(),
        get_settings().APP_PUBLIC_URL,
        email_cfg,
    )
    # Never include passwords in printable pass metadata; activation_token is returned once to desk admin
    return {
        "id": p.id,
        "pass_code": p.pass_code,
        "bidder_number": p.bidder_number,
        "team_name": team.name,
        "tournament_name": tournament.name if tournament else "Tournament",
        "authorised_bidder_name": p.authorised_bidder_name,
        "authorised_email": p.authorised_email,
        "status": p.status,
        "expires_at": p.expires_at.isoformat(),
        "activation_token": activation_token,
        "instructions": "Visit Team Pass Activation, enter Pass Code + Activation Token, and set a personal bidder password.",
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_team_desk(
    payload: TeamRegisterRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "auctioneer", "registration_manager", "operator")),
    db: Session = Depends(get_db),
):
    org = resolve_user_organisation(db, current_user)
    tournament = assert_tournament_in_org(db, payload.tournament_id, org.id)

    if tournament.organisation_id is not None:
        check_usage_limit(db, tournament.organisation_id, "teams_per_tournament", tournament_id=tournament.id, proposed_increment=1)

    dup = db.query(Team).filter(
        Team.tournament_id == payload.tournament_id,
        Team.name.ilike(payload.name.strip()),
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail="A team with this name is already registered in this tournament")

    owner_user_id = current_user.id if current_user and current_user.role.name == "team" else None
    if not owner_user_id:
        existing_user = db.query(User).filter(User.email == payload.owner_email.lower()).first()
        if existing_user:
            owner_user_id = existing_user.id
        elif payload.owner_password:
            owner_role = db.query(Role).filter(Role.name == "team").first()
            base_uname = payload.owner_email.split("@")[0].lower()
            uname = base_uname
            suffix = 1
            while db.query(User).filter(User.username == uname).first():
                uname = f"{base_uname}{suffix}"
                suffix += 1
            new_owner = User(
                email=payload.owner_email.lower(),
                username=uname,
                full_name=payload.owner_name,
                phone=payload.owner_phone,
                hashed_password=hash_password(payload.owner_password),
                role_id=owner_role.id,
                is_active=True,
                is_verified=True,
            )
            db.add(new_owner)
            db.flush()
            owner_user_id = new_owner.id

    count = db.query(Team).filter(Team.tournament_id == payload.tournament_id).count() + 1
    team_code = f"{tournament.short_name.replace(' ', '').upper()[:4]}-T{count:03d}"
    while db.query(Team).filter(Team.team_code == team_code).first():
        count += 1
        team_code = f"{tournament.short_name.replace(' ', '').upper()[:4]}-T{count:03d}"

    reg_code = f"REG-T-{payload.tournament_id}-{count:03d}"
    qr_path = generate_qr_code(f"TEAM|{team_code}|{payload.name}|{reg_code}", f"team_{team_code}")

    settings = db.query(AuctionSetting).filter(AuctionSetting.tournament_id == payload.tournament_id).first()
    initial_purse = to_decimal(settings.initial_purse if settings else 10000000)

    team = Team(
        tournament_id=payload.tournament_id,
        team_code=team_code,
        registration_code=reg_code,
        name=payload.name.strip(),
        short_name=payload.short_name.strip().upper(),
        logo_url=payload.logo_url,
        primary_color=payload.primary_color,
        secondary_color=payload.secondary_color,
        owner_user_id=owner_user_id,
        owner_name=payload.owner_name,
        owner_phone=payload.owner_phone,
        owner_email=payload.owner_email.lower(),
        city=payload.city,
        representative_name=payload.representative_name,
        representative_phone=payload.representative_phone,
        qr_code_path=qr_path,
        status="registered",
        initial_purse=initial_purse,
        spent_purse=to_decimal(0),
        remaining_purse=initial_purse,
        players_count=0,
    )
    db.add(team)
    db.flush()

    db.add(
        TeamMember(
            team_id=team.id,
            user_id=owner_user_id,
            name=payload.owner_name,
            role_title="Franchise Owner",
            phone=payload.owner_phone,
            email=payload.owner_email.lower(),
        )
    )
    log_audit(db, "team.registered", "team", team.id, user_id=owner_user_id, tournament_id=payload.tournament_id, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(team)
    return serialize_team(team, db, include_pii=True)


@router.post("/{team_id}/decision")
def review_team(
    team_id: int,
    payload: ApprovalDecision,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "registration_manager")),
    db: Session = Depends(get_db),
):
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    org = resolve_user_organisation(db, current_user)
    tourney = db.query(Tournament).filter(Tournament.id == team.tournament_id).first()
    if tourney and tourney.organisation_id is not None and tourney.organisation_id != org.id:
        raise HTTPException(status_code=403, detail="Cross-organisation access denied")

    if payload.decision not in {"draft", "registered", "approved", "suspended", "rejected"}:
        raise HTTPException(status_code=400, detail="Invalid team status")
    team.status = payload.decision
    team.rejection_reason = payload.reason if payload.decision == "rejected" else None
    team.reviewed_by = current_user.id
    team.reviewed_at = datetime.now(timezone.utc)

    if payload.decision == "approved":
        existing_alloc = db.query(PurseTransaction).filter(
            PurseTransaction.team_id == team.id,
            PurseTransaction.transaction_type == "initial_allocation",
        ).first()
        if not existing_alloc:
            db.add(
                PurseTransaction(
                    tournament_id=team.tournament_id,
                    team_id=team.id,
                    transaction_type="initial_allocation",
                    amount=team.initial_purse,
                    balance_before=0,
                    balance_after=team.initial_purse,
                    description=f"Initial purse allocated upon approval for {team.name}",
                    created_by=current_user.id,
                )
            )
        # Activate nominated bidders
        db.query(TeamBidder).filter(TeamBidder.team_id == team.id).update({"is_active": True})
        if team.owner_user_id:
            create_notification(
                db,
                user_id=team.owner_user_id,
                tournament_id=team.tournament_id,
                title="Team Registration Approved",
                message=f"{team.name} ({team.team_code}) is approved for the auction!",
                category="success",
                link="/team",
            )
    else:
        if team.owner_user_id:
            create_notification(
                db,
                user_id=team.owner_user_id,
                tournament_id=team.tournament_id,
                title="Team Registration Rejected",
                message=f"{team.name} registration was rejected. Reason: {payload.reason or 'Not specified'}",
                category="error",
            )

    log_audit(
        db,
        f"team.{payload.decision}",
        "team",
        team.id,
        user_id=current_user.id,
        tournament_id=team.tournament_id,
        details={"reason": payload.reason},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(team)
    if team.owner_email:
        send_transactional_email(
            team.owner_email,
            f"Team Registration {payload.decision.title()}: {team.name}",
            f"<p>Your team <strong>{team.name}</strong> ({team.team_code}) has been <strong>{payload.decision}</strong>.</p>",
            db=db,
        )
    return serialize_team(team, db, include_pii=True)


@router.patch("/{team_id}")
def update_team(
    team_id: int,
    payload: TeamUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    role_name = current_user.role.name
    if role_name not in {"super_admin", "operator"} and team.owner_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorised to edit this team")

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(team, k, v)
    db.commit()
    db.refresh(team)
    return serialize_team(team, db, include_pii=True)


@router.post("/{team_id}/logo")
async def upload_team_logo(
    team_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    role_name = current_user.role.name
    if role_name not in {"super_admin", "operator"} and team.owner_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorised")
    url = await save_uploaded_file(file, "logos", allow_pdf=False)
    team.logo_url = url
    db.commit()
    return {"logo_url": url}


@router.post("/{team_id}/bidders", status_code=status.HTTP_201_CREATED)
def nominate_bidder(
    team_id: int,
    payload: BidderNominateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    role_name = current_user.role.name
    if role_name not in {"super_admin", "operator"} and team.owner_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only team owner or admin can nominate authorised bidders")

    bidder_user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not bidder_user:
        bidder_role = db.query(Role).filter(Role.name == "team").first()
        base_uname = payload.email.split("@")[0].lower()
        uname = base_uname
        suffix = 1
        while db.query(User).filter(User.username == uname).first():
            uname = f"{base_uname}{suffix}"
            suffix += 1
        generated_pw = payload.password or secrets.token_urlsafe(24)
        bidder_user = User(
            email=payload.email.lower(),
            username=uname,
            full_name=payload.bidder_name,
            phone=payload.phone,
            hashed_password=hash_password(generated_pw),
            role_id=bidder_role.id,
            is_active=True,
            is_verified=True,
        )
        db.add(bidder_user)
        db.flush()

    existing_assignment = db.query(TeamBidder).filter(
        TeamBidder.team_id == team.id,
        TeamBidder.user_id == bidder_user.id,
    ).first()
    if existing_assignment:
        raise HTTPException(status_code=409, detail="This user is already nominated as a bidder for this team")

    bidder = TeamBidder(
        team_id=team.id,
        user_id=bidder_user.id,
        bidder_name=payload.bidder_name,
        phone=payload.phone,
        email=payload.email.lower(),
        is_active=(team.status == "approved"),
        nominated_by=current_user.id,
    )
    db.add(bidder)
    log_audit(db, "team.bidder_nominated", "team", team.id, user_id=current_user.id, tournament_id=team.tournament_id, details={"email": payload.email}, ip_address=get_client_ip(request))
    db.commit()
    return {
        "id": bidder.id,
        "team_id": team.id,
        "user_id": bidder_user.id,
        "bidder_name": bidder.bidder_name,
        "email": bidder.email,
        "is_active": bidder.is_active,
    }


@router.patch("/{team_id}/bidders/{bidder_id}/toggle")
def toggle_bidder_status(
    team_id: int,
    bidder_id: int,
    current_user: User = Depends(require_roles("super_admin", "operator", "team")),
    db: Session = Depends(get_db),
):
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    if current_user.role.name == "team" and team.owner_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorised for this team")
    bidder = db.query(TeamBidder).filter(TeamBidder.id == bidder_id, TeamBidder.team_id == team_id).first()
    if not bidder:
        raise HTTPException(status_code=404, detail="Bidder not found")
    bidder.is_active = not bidder.is_active
    db.commit()
    return {"id": bidder.id, "is_active": bidder.is_active}
