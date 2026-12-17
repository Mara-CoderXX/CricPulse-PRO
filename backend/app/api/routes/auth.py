from datetime import datetime, timedelta, timezone
import secrets
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import (
    build_user_context,
    check_rate_limit,
    get_client_ip,
    get_current_user,
    require_roles,
)
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.models.auth import PasswordResetToken, Role, User, UserSession
from app.schemas.schemas import (
    AdminUserCreate,
    LoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    TokenResponse,
    UserOut,
    UserRegister,
)
from app.services.utils import log_audit

router = APIRouter(prefix="/auth", tags=["Authentication"])
settings = get_settings()


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, request: Request, db: Session = Depends(get_db)):
    ip = get_client_ip(request)
    check_rate_limit(f"register:{ip}", 20, 60)

    # Public self-registration only permits non-privileged roles
    allowed_public_roles = {"viewer", "player", "team_owner"}
    if payload.role_name not in allowed_public_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self-registration is only permitted for viewer, player, or team_owner roles",
        )

    existing = db.query(User).filter(
        or_(User.email == payload.email.lower(), User.username == payload.username.lower())
    ).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email or username already exists")

    role = db.query(Role).filter(Role.name == payload.role_name).first()
    if not role:
        raise HTTPException(status_code=400, detail="Invalid role specified")

    user = User(
        email=payload.email.lower(),
        username=payload.username.lower(),
        full_name=payload.full_name,
        phone=payload.phone,
        hashed_password=hash_password(payload.password),
        role_id=role.id,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.flush()

    ctx = build_user_context(user, db)
    access_token, jti, expires_at = create_access_token(user.id, role.name, ctx["permissions"])
    refresh_token = create_refresh_token(user.id)

    db.add(
        UserSession(
            user_id=user.id,
            jti=jti,
            expires_at=expires_at,
            ip_address=ip,
        )
    )
    log_audit(db, "user.registered", "user", user.id, user_id=user.id, details={"role": role.name}, ip_address=ip)
    db.commit()

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=expires_at,
        user=UserOut(**ctx),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    ip = get_client_ip(request)
    check_rate_limit(f"login:{ip}", settings.RATE_LIMIT_LOGIN_PER_MIN, 60)

    ident = payload.identifier.strip().lower()
    user = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(or_(User.email == ident, User.username == ident))
        .first()
    )
    if not user or not verify_password(payload.password, user.hashed_password):
        log_audit(db, "auth.login_failed", "user", None, details={"identifier": ident}, ip_address=ip)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated")

    ctx = build_user_context(user, db)
    access_token, jti, expires_at = create_access_token(user.id, user.role.name, ctx["permissions"])
    refresh_token = create_refresh_token(user.id)

    db.add(
        UserSession(
            user_id=user.id,
            jti=jti,
            expires_at=expires_at,
            ip_address=ip,
        )
    )
    log_audit(db, "auth.login", "user", user.id, user_id=user.id, ip_address=ip)
    db.commit()

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=expires_at,
        user=UserOut(**ctx),
    )


@router.post("/logout")
def logout(request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header.split(" ", 1)[1].strip()
        try:
            payload = decode_token(token)
            jti = payload.get("jti")
            if jti:
                session = db.query(UserSession).filter(UserSession.jti == jti).first()
                if session:
                    session.is_revoked = True
        except Exception:
            pass
    log_audit(db, "auth.logout", "user", current_user.id, user_id=current_user.id, ip_address=get_client_ip(request))
    db.commit()
    return {"message": "Logged out successfully"}


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return UserOut(**build_user_context(current_user, db))


@router.post("/password-reset/request")
def request_password_reset(payload: PasswordResetRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user:
        return {"message": "If an account exists for that email, a reset token has been generated."}
    token_str = secrets.token_urlsafe(24)
    reset_entry = PasswordResetToken(
        user_id=user.id,
        token=token_str,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
    )
    db.add(reset_entry)
    log_audit(db, "auth.password_reset_requested", "user", user.id, user_id=user.id)
    db.commit()
    # Offline-first: return token directly in local dev or log notice; in real SMTP setup it's emailed
    return {
        "message": "Password reset token generated. Contact tournament admin or use the token below in offline mode.",
        "reset_token": token_str if settings.ENVIRONMENT != "production" else None,
    }


@router.post("/password-reset/confirm")
def confirm_password_reset(payload: PasswordResetConfirm, db: Session = Depends(get_db)):
    entry = db.query(PasswordResetToken).filter(
        PasswordResetToken.token == payload.token,
        PasswordResetToken.used == False,
    ).first()
    if not entry:
        raise HTTPException(status_code=400, detail="Invalid or already used reset token")

    now = datetime.now(timezone.utc)
    exp = entry.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        raise HTTPException(status_code=400, detail="Reset token has expired")

    user = db.query(User).filter(User.id == entry.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.hashed_password = hash_password(payload.new_password)
    entry.used = True
    # Revoke active sessions
    db.query(UserSession).filter(UserSession.user_id == user.id).update({"is_revoked": True})
    log_audit(db, "auth.password_reset_completed", "user", user.id, user_id=user.id)
    db.commit()
    return {"message": "Password updated successfully"}


@router.get("/roles")
def list_roles(db: Session = Depends(get_db)):
    roles = db.query(Role).order_by(Role.id).all()
    return [{"id": r.id, "name": r.name, "display_name": r.display_name, "description": r.description} for r in roles]


@router.get("/users", response_model=List[UserOut])
def list_users(
    current_user: User = Depends(require_roles("super_admin", "tournament_admin")),
    db: Session = Depends(get_db),
):
    users = db.query(User).options(joinedload(User.role)).order_by(User.id).all()
    return [UserOut(**build_user_context(u, db)) for u in users]


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def admin_create_user(
    payload: AdminUserCreate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "tournament_admin")),
    db: Session = Depends(get_db),
):
    if payload.role_name == "super_admin" and current_user.role.name != "super_admin":
        raise HTTPException(status_code=403, detail="Only Super Admin can create Super Admin accounts")

    role = db.query(Role).filter(Role.name == payload.role_name).first()
    if not role:
        raise HTTPException(status_code=400, detail="Unknown role")

    existing = db.query(User).filter(
        or_(User.email == payload.email.lower(), User.username == payload.username.lower())
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail="User with this email or username already exists")

    user = User(
        email=payload.email.lower(),
        username=payload.username.lower(),
        full_name=payload.full_name,
        phone=payload.phone,
        hashed_password=hash_password(payload.password),
        role_id=role.id,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.flush()
    log_audit(
        db,
        "admin.user_created",
        "user",
        user.id,
        user_id=current_user.id,
        details={"role": role.name},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(user)
    return UserOut(**build_user_context(user, db))
