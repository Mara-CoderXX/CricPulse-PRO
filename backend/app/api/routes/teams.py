from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, get_current_user_optional, require_roles
from app.core.database import get_db
from app.core.security import hash_password
from app.models.auth import Role, User
from app.models.auction import PurseTransaction, TeamSquad
from app.models.player import Player
from app.models.team import Team, TeamBidder, TeamMember
from app.models.tournament import AuctionSetting, Tournament
from app.schemas.schemas import (
    ApprovalDecision,
    BidderNominateRequest,
    TeamRegisterRequest,
    TeamUpdateRequest,
)
from app.services.email_service import send_transactional_email
from app.services.utils import create_notification, generate_qr_code, log_audit, save_uploaded_file

router = APIRouter(prefix="/teams", tags=["Teams"])


def serialize_team(t: Team, db: Session, include_squad: bool = False) -> dict:
    bidders = db.query(TeamBidder).filter(TeamBidder.team_id == t.id).all()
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
        "owner_user_id": t.owner_user_id,
        "owner_name": t.owner_name,
        "owner_phone": t.owner_phone,
        "owner_email": t.owner_email,
        "city": t.city,
        "representative_name": t.representative_name,
        "representative_phone": t.representative_phone,
        "documents_json": t.documents_json or [],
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
    db: Session = Depends(get_db),
):
    q = db.query(Team)
    if tournament_id:
        q = q.filter(Team.tournament_id == tournament_id)
    if status_filter:
        q = q.filter(Team.status == status_filter)
    teams = q.order_by(Team.id.asc()).all()
    return [serialize_team(t, db, include_squad=True) for t in teams]


@router.get("/{team_id}")
def get_team(team_id: int, db: Session = Depends(get_db)):
    t = db.query(Team).filter(Team.id == team_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Team not found")
    data = serialize_team(t, db, include_squad=True)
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
    return data


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_team(
    payload: TeamRegisterRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    tournament = db.query(Tournament).filter(Tournament.id == payload.tournament_id).first()
    if not tournament:
        raise HTTPException(status_code=404, detail="Tournament not found")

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
    initial_purse = float(settings.initial_purse) if settings else 10000000.0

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
        status="pending",
        initial_purse=initial_purse,
        spent_purse=0,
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
    return serialize_team(team, db)


@router.post("/{team_id}/decision")
def review_team(
    team_id: int,
    payload: ApprovalDecision,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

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
    return serialize_team(team, db)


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
    return serialize_team(team, db)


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
        bidder_user = User(
            email=payload.email.lower(),
            username=uname,
            full_name=payload.bidder_name,
            phone=payload.phone,
            hashed_password=hash_password(payload.password or "Bidder@2026"),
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
