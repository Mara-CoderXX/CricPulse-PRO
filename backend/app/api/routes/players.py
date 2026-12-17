import csv
from datetime import datetime, timezone
import io
from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, get_current_user_optional, require_roles
from app.core.database import get_db
from app.core.security import hash_password
from app.models.auth import Role, User
from app.models.player import Player, PlayerRegistration
from app.models.team import Team
from app.models.tournament import PlayerCategory, Tournament
from app.schemas.schemas import ApprovalDecision, PlayerRegisterRequest, PlayerUpdateRequest
from app.services.email_service import send_transactional_email
from app.services.utils import create_notification, generate_qr_code, log_audit, save_uploaded_file

router = APIRouter(prefix="/players", tags=["Players"])


def serialize_player(p: Player, db: Session) -> dict:
    cat = db.query(PlayerCategory).filter(PlayerCategory.id == p.category_id).first() if p.category_id else None
    sold_team = db.query(Team).filter(Team.id == p.sold_team_id).first() if p.sold_team_id else None
    reg = db.query(PlayerRegistration).filter(PlayerRegistration.player_id == p.id).order_by(PlayerRegistration.id.desc()).first()
    return {
        "id": p.id,
        "tournament_id": p.tournament_id,
        "user_id": p.user_id,
        "player_code": p.player_code,
        "registration_code": reg.registration_code if reg else None,
        "full_name": p.full_name,
        "photo_url": p.photo_url,
        "date_of_birth": p.date_of_birth.isoformat() if p.date_of_birth else None,
        "mobile": p.mobile,
        "email": p.email,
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
        "created_at": p.created_at.isoformat() if p.created_at else None,
    }


@router.get("")
def list_players(
    tournament_id: Optional[int] = None,
    status_filter: Optional[str] = None,
    role_filter: Optional[str] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
):
    q = db.query(Player)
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
    return [serialize_player(p, db) for p in players]


@router.get("/export-csv")
def export_players_csv(
    tournament_id: Optional[int] = None,
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    q = db.query(Player)
    if tournament_id:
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
            p.player_code, p.full_name, p.email, p.mobile, p.city,
            p.primary_role, p.batting_style, p.bowling_style, p.classification,
            float(p.base_price), float(p.sold_price) if p.sold_price else "", p.status,
        ])

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=players_export.csv"},
    )


@router.get("/{player_id}")
def get_player(player_id: int, db: Session = Depends(get_db)):
    p = db.query(Player).filter(Player.id == player_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Player not found")
    return serialize_player(p, db)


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
    return serialize_player(player, db)


@router.post("/{player_id}/decision")
def review_player(
    player_id: int,
    payload: ApprovalDecision,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    player = db.query(Player).filter(Player.id == player_id).first()
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")

    if payload.category_id is not None:
        player.category_id = payload.category_id
    if payload.base_price is not None:
        player.base_price = payload.base_price

    player.status = "approved" if payload.decision == "approved" else "rejected"

    reg = db.query(PlayerRegistration).filter(PlayerRegistration.player_id == player.id).order_by(PlayerRegistration.id.desc()).first()
    if reg:
        reg.status = payload.decision
        reg.verification_notes = payload.reason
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
    return serialize_player(player, db)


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
    return serialize_player(player, db)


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
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    tournament = db.query(Tournament).filter(Tournament.id == tournament_id).first()
    if not tournament:
        raise HTTPException(status_code=404, detail="Tournament not found")

    raw = (await file.read()).decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(raw))
    imported = 0
    skipped = 0
    count = db.query(Player).filter(Player.tournament_id == tournament_id).count()
    prefix = tournament.short_name.replace(" ", "").upper()[:4]

    for row in reader:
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
            base_price=float(row.get("base_price") or 100000),
            status="approved",
            qr_code_path=qr_path,
        )
        db.add(p)
        db.flush()
        db.add(PlayerRegistration(player_id=p.id, tournament_id=tournament_id, registration_code=reg_code, status="approved", reviewed_by=current_user.id, reviewed_at=datetime.now(timezone.utc)))
        imported += 1

    db.commit()
    return {"imported": imported, "skipped": skipped}
