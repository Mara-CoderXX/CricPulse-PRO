import base64
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
from typing import List, Optional
from urllib.parse import urlencode
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
import httpx
import jwt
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
    hash_token,
    verify_password,
)
from app.models.auth import PasswordResetToken, Role, User, UserOAuthAccount, UserSession
from app.models.tenant import Organisation, OrganisationMember, UserPreference
from app.services.entitlements import check_usage_limit, get_current_organisation
from app.schemas.schemas import (
    AdminUserCreate,
    ChangePasswordRequest,
    LoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    ProfileUpdate,
    RefreshTokenRequest,
    TokenResponse,
    UserOut,
    UserRegister,
)
from app.services.email_service import send_password_reset_email, snapshot_email_config
from app.services.utils import log_audit

router = APIRouter(prefix="/auth", tags=["Authentication"])
settings = get_settings()


def _set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    secure = bool(settings.COOKIE_SECURE)
    csrf_token = secrets.token_urlsafe(24)
    response.set_cookie(
        key="cricpulse_access",
        value=access_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    response.set_cookie(
        key="cricpulse_refresh",
        value=refresh_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/auth",
    )
    response.set_cookie(
        key="cricpulse_csrf",
        value=csrf_token,
        httponly=False,
        secure=secure,
        samesite="lax",
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie("cricpulse_access", path="/")
    response.delete_cookie("cricpulse_refresh", path="/api/auth")
    response.delete_cookie("cricpulse_csrf", path="/")


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = get_client_ip(request)
    check_rate_limit(f"register:{ip}", 20, 60)

    # Public self-registration only permits non-privileged roles
    allowed_public_roles = {"viewer", "player", "team"}
    if payload.role_name not in allowed_public_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self-registration is only permitted for viewer, player, or team roles",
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

    default_org = db.query(Organisation).order_by(Organisation.id.asc()).first()
    if default_org:
        db.add(
            OrganisationMember(
                organisation_id=default_org.id,
                user_id=user.id,
                role_id=role.id,
                is_default=True,
                is_active=True,
            )
        )
        db.flush()

    ctx = build_user_context(user, db)
    access_token, jti, expires_at = create_access_token(user.id, role.name, ctx["permissions"])
    refresh_token, refresh_jti, family_id, _ = create_refresh_token(user.id)

    db.add(
        UserSession(
            user_id=user.id,
            jti=jti,
            refresh_jti_hash=hash_token(refresh_jti),
            family_id=family_id,
            expires_at=expires_at,
            ip_address=ip,
        )
    )
    log_audit(db, "user.registered", "user", user.id, user_id=user.id, details={"role": role.name}, ip_address=ip)
    db.commit()

    _set_auth_cookies(response, access_token, refresh_token)
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=expires_at,
        user=UserOut(**ctx),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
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
    refresh_token, refresh_jti, family_id, _ = create_refresh_token(user.id)

    db.add(
        UserSession(
            user_id=user.id,
            jti=jti,
            refresh_jti_hash=hash_token(refresh_jti),
            family_id=family_id,
            expires_at=expires_at,
            ip_address=ip,
        )
    )
    log_audit(db, "auth.login", "user", user.id, user_id=user.id, ip_address=ip)
    db.commit()

    _set_auth_cookies(response, access_token, refresh_token)
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=expires_at,
        user=UserOut(**ctx),
    )


@router.post("/refresh", response_model=TokenResponse)
def refresh_session(
    request: Request,
    response: Response,
    payload: Optional[RefreshTokenRequest] = None,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    check_rate_limit(f"refresh:{ip}", settings.RATE_LIMIT_LOGIN_PER_MIN, 60)

    raw_refresh = (payload.refresh_token if payload and payload.refresh_token else None) or request.cookies.get("cricpulse_refresh")
    if not raw_refresh:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token required")

    # Enforce CSRF when refresh comes strictly via cookie
    if not (payload and payload.refresh_token) and request.cookies.get("cricpulse_refresh"):
        csrf_cookie = request.cookies.get("cricpulse_csrf")
        csrf_header = request.headers.get("X-CSRF-Token")
        if not csrf_cookie or not csrf_header or csrf_cookie != csrf_header:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF verification failed")

    try:
        decoded = decode_token(raw_refresh, expected_audience="customer")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token has expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    if decoded.get("type") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")

    refresh_jti = decoded.get("jti")
    family_id = decoded.get("fam")
    if not refresh_jti:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed refresh token")

    jti_hash = hash_token(refresh_jti)
    session = db.query(UserSession).filter(UserSession.refresh_jti_hash == jti_hash).first()
    if not session:
        # Unknown token -> if family_id exists, revoke entire family defensively
        if family_id:
            db.query(UserSession).filter(UserSession.family_id == family_id).update({"is_revoked": True})
            db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh session not found")

    if session.is_revoked or session.rotated_at is not None:
        # Reuse detected! Revoke entire token family immediately
        if session.family_id:
            db.query(UserSession).filter(UserSession.family_id == session.family_id).update({"is_revoked": True})
        else:
            db.query(UserSession).filter(UserSession.user_id == session.user_id).update({"is_revoked": True})
        log_audit(
            db,
            "auth.refresh_token_reuse_detected",
            "user_session",
            session.id,
            user_id=session.user_id,
            ip_address=ip,
        )
        db.commit()
        _clear_auth_cookies(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token reuse detected; session family revoked")

    user = db.query(User).options(joinedload(User.role)).filter(User.id == session.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive or not found")

    now = datetime.now(timezone.utc)
    session.is_revoked = True
    session.rotated_at = now

    ctx = build_user_context(user, db)
    new_access, new_jti, new_expires_at = create_access_token(user.id, user.role.name, ctx["permissions"])
    new_refresh, new_refresh_jti, fam_id, _ = create_refresh_token(user.id, family_id=session.family_id or family_id)

    db.add(
        UserSession(
            user_id=user.id,
            jti=new_jti,
            refresh_jti_hash=hash_token(new_refresh_jti),
            family_id=fam_id,
            expires_at=new_expires_at,
            ip_address=ip,
        )
    )
    log_audit(db, "auth.token_refreshed", "user", user.id, user_id=user.id, ip_address=ip)
    db.commit()

    _set_auth_cookies(response, new_access, new_refresh)
    return TokenResponse(
        access_token=new_access,
        refresh_token=new_refresh,
        expires_at=new_expires_at,
        user=UserOut(**ctx),
    )


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    auth_header = request.headers.get("Authorization", "")
    token = None
    if auth_header.startswith("Bearer "):
        token = auth_header.split(" ", 1)[1].strip()
    elif request.cookies.get("cricpulse_access"):
        token = request.cookies.get("cricpulse_access")

    if token:
        try:
            payload = decode_token(token, expected_audience="customer")
            jti = payload.get("jti")
            if jti:
                session = db.query(UserSession).filter(UserSession.jti == jti).first()
                if session:
                    if session.family_id:
                        db.query(UserSession).filter(UserSession.family_id == session.family_id).update({"is_revoked": True})
                    else:
                        session.is_revoked = True
        except Exception:
            pass

    log_audit(db, "auth.logout", "user", current_user.id, user_id=current_user.id, ip_address=get_client_ip(request))
    db.commit()
    _clear_auth_cookies(response)
    return {"message": "Logged out successfully"}


def _oauth_error_redirect(reason: str) -> RedirectResponse:
    target = f"{settings.APP_PUBLIC_URL.rstrip('/')}/login?{urlencode({'oauth_error': reason})}"
    resp = RedirectResponse(url=target, status_code=302)
    resp.delete_cookie("cricpulse_oauth_nonce", path="/api/auth/oauth")
    return resp


@router.get("/oauth/google/start")
def google_oauth_start(request: Request):
    ip = get_client_ip(request)
    check_rate_limit(f"oauth_start:{ip}", settings.RATE_LIMIT_LOGIN_PER_MIN, 60)
    if not settings.google_oauth_enabled:
        raise HTTPException(status_code=503, detail="Google OAuth is not configured on this installation")

    code_verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
    code_challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    nonce = secrets.token_urlsafe(24)

    state_tok = jwt.encode(
        {
            "nonce": nonce,
            "cv": code_verifier,
            "aud": "oauth_state",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
        },
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )
    params = urlencode(
        {
            "client_id": settings.GOOGLE_OAUTH_CLIENT_ID.strip(),
            "redirect_uri": settings.get_google_redirect_uri(),
            "response_type": "code",
            "scope": "openid email profile",
            "state": state_tok,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "access_type": "online",
            "prompt": "select_account",
        }
    )
    resp = RedirectResponse(url=f"https://accounts.google.com/o/oauth2/v2/auth?{params}", status_code=302)
    resp.set_cookie(
        key="cricpulse_oauth_nonce",
        value=nonce,
        httponly=True,
        secure=bool(settings.COOKIE_SECURE),
        samesite="lax",
        max_age=600,
        path="/api/auth/oauth",
    )
    return resp


@router.get("/oauth/google/callback")
def google_oauth_callback(
    request: Request,
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    check_rate_limit(f"oauth_cb:{ip}", settings.RATE_LIMIT_LOGIN_PER_MIN, 60)

    if error:
        return _oauth_error_redirect(error)
    if not code or not state or not settings.google_oauth_enabled:
        return _oauth_error_redirect("missing_code_or_state")

    cookie_nonce = request.cookies.get("cricpulse_oauth_nonce") or ""
    try:
        decoded_state = decode_token(state, expected_audience="oauth_state")
    except jwt.InvalidTokenError:
        return _oauth_error_redirect("invalid_state")

    state_nonce = str(decoded_state.get("nonce") or "")
    code_verifier = str(decoded_state.get("cv") or "")
    if not cookie_nonce or not state_nonce or not hmac.compare_digest(cookie_nonce, state_nonce) or not code_verifier:
        return _oauth_error_redirect("csrf_state_mismatch")

    try:
        tok_resp = httpx.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": settings.GOOGLE_OAUTH_CLIENT_ID.strip(),
                "client_secret": settings.GOOGLE_OAUTH_CLIENT_SECRET.strip(),
                "redirect_uri": settings.get_google_redirect_uri(),
                "grant_type": "authorization_code",
                "code_verifier": code_verifier,
            },
            timeout=10.0,
        )
        if tok_resp.status_code != 200:
            return _oauth_error_redirect("token_exchange_failed")
        provider_access_token = tok_resp.json().get("access_token")
        if not provider_access_token:
            return _oauth_error_redirect("missing_provider_token")

        info_resp = httpx.get(
            "https://openidconnect.googleapis.com/v1/userinfo",
            headers={"Authorization": f"Bearer {provider_access_token}"},
            timeout=10.0,
        )
        if info_resp.status_code != 200:
            return _oauth_error_redirect("userinfo_failed")
        profile = info_resp.json()
    except Exception:
        return _oauth_error_redirect("oauth_network_error")

    sub = str(profile.get("sub") or "").strip()
    email_clean = str(profile.get("email") or "").strip().lower()
    if not sub or not email_clean or profile.get("email_verified") is not True:
        return _oauth_error_redirect("email_not_verified")

    oauth_link = (
        db.query(UserOAuthAccount)
        .filter(UserOAuthAccount.provider == "google", UserOAuthAccount.provider_subject == sub)
        .first()
    )
    user = None
    if oauth_link:
        user = db.query(User).options(joinedload(User.role)).filter(User.id == oauth_link.user_id).first()

    if not user:
        user = db.query(User).options(joinedload(User.role)).filter(User.email == email_clean).first()
        if user:
            db.add(UserOAuthAccount(user_id=user.id, provider="google", provider_subject=sub, email=email_clean))
            user.is_verified = True
        else:
            viewer_role = db.query(Role).filter(Role.name == "viewer").first()
            if not viewer_role:
                return _oauth_error_redirect("role_missing")
            base_uname = re.sub(r"[^a-z0-9_]+", "_", email_clean.split("@")[0]).strip("_") or "user"
            uname = base_uname[:48]
            while db.query(User).filter(User.username == uname).first():
                uname = f"{base_uname[:40]}_{secrets.token_hex(2)}"
            full_name = str(profile.get("name") or uname).strip()[:150]
            user = User(
                email=email_clean,
                username=uname,
                full_name=full_name,
                hashed_password=hash_password(secrets.token_urlsafe(32)),
                role_id=viewer_role.id,
                is_active=True,
                is_verified=True,
            )
            db.add(user)
            db.flush()
            db.add(UserOAuthAccount(user_id=user.id, provider="google", provider_subject=sub, email=email_clean))
            default_org = (
                db.query(Organisation)
                .filter(Organisation.status == "active")
                .order_by(Organisation.id.asc())
                .first()
            )
            if default_org:
                db.add(
                    OrganisationMember(
                        organisation_id=default_org.id,
                        user_id=user.id,
                        role_id=viewer_role.id,
                        is_default=True,
                        is_active=True,
                    )
                )
            db.flush()
            user = db.query(User).options(joinedload(User.role)).filter(User.id == user.id).first()

    if not user.is_active:
        return _oauth_error_redirect("account_disabled")

    ctx = build_user_context(user, db)
    access_token, jti, expires_at = create_access_token(user.id, user.role.name, ctx["permissions"])
    refresh_token, refresh_jti, family_id, _ = create_refresh_token(user.id)

    db.add(
        UserSession(
            user_id=user.id,
            jti=jti,
            refresh_jti_hash=hash_token(refresh_jti),
            family_id=family_id,
            expires_at=expires_at,
            ip_address=ip,
        )
    )
    log_audit(db, "auth.oauth_google_login", "user", user.id, user_id=user.id, ip_address=ip)
    db.commit()

    redirect = RedirectResponse(url=f"{settings.APP_PUBLIC_URL.rstrip('/')}/login?oauth=success", status_code=302)
    redirect.delete_cookie("cricpulse_oauth_nonce", path="/api/auth/oauth")
    _set_auth_cookies(redirect, access_token, refresh_token)
    return redirect


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return UserOut(**build_user_context(current_user, db))


@router.patch("/me", response_model=UserOut)
def update_my_profile(
    payload: ProfileUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.full_name = payload.full_name.strip()
    current_user.phone = payload.phone.strip() if payload.phone and payload.phone.strip() else None

    if payload.locale is not None or payload.timezone is not None:
        pref = db.query(UserPreference).filter(UserPreference.user_id == current_user.id).first()
        if not pref:
            pref = UserPreference(user_id=current_user.id)
            db.add(pref)
        if payload.locale is not None and payload.locale.strip():
            pref.locale = payload.locale.strip()
        if payload.timezone is not None and payload.timezone.strip():
            pref.timezone = payload.timezone.strip()

    log_audit(
        db,
        "auth.profile_updated",
        "user",
        current_user.id,
        user_id=current_user.id,
        details={"updated_fields": ["full_name", "phone", "preferences"]},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    return UserOut(**build_user_context(current_user, db))


@router.post("/change-password")
def change_my_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    check_rate_limit(f"pwchange:{current_user.id}", settings.RATE_LIMIT_RESET_PER_MIN * 2, 60)

    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if verify_password(payload.new_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="New password must differ from your current password")

    current_user.hashed_password = hash_password(payload.new_password)

    # Revoke other active sessions while preserving the current active session
    current_jti = None
    auth_header = request.headers.get("Authorization", "")
    raw_token = None
    if auth_header.startswith("Bearer "):
        raw_token = auth_header.split(" ", 1)[1].strip()
    elif request.cookies.get("cricpulse_access"):
        raw_token = request.cookies.get("cricpulse_access")
    if raw_token:
        try:
            decoded = decode_token(raw_token, expected_audience="customer")
            current_jti = decoded.get("jti")
        except Exception:
            current_jti = None

    q = db.query(UserSession).filter(UserSession.user_id == current_user.id, UserSession.is_revoked == False)
    if current_jti:
        q = q.filter(UserSession.jti != current_jti)
    q.update({"is_revoked": True})

    log_audit(db, "auth.password_changed", "user", current_user.id, user_id=current_user.id, ip_address=ip)
    db.commit()
    return {"message": "Password changed successfully"}


@router.post("/password-reset/request")
def request_password_reset(
    payload: PasswordResetRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    email_clean = payload.email.strip().lower()
    check_rate_limit(f"pwreset_req:{ip}", settings.RATE_LIMIT_RESET_PER_MIN, 60)
    check_rate_limit(f"pwreset_email:{email_clean}", settings.RATE_LIMIT_RESET_PER_MIN, 300)

    user = db.query(User).filter(User.email == email_clean).first()
    if not user:
        return {"message": "If an account exists for that email, password reset instructions have been issued."}

    token_str = secrets.token_urlsafe(32)
    reset_entry = PasswordResetToken(
        user_id=user.id,
        token=None,
        token_hash=hash_token(token_str),
        expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
    )
    db.add(reset_entry)
    log_audit(db, "auth.password_reset_requested", "user", user.id, user_id=user.id, ip_address=ip)
    db.commit()

    email_cfg = snapshot_email_config(db)
    background_tasks.add_task(
        send_password_reset_email,
        user.email,
        user.full_name,
        token_str,
        settings.APP_PUBLIC_URL,
        email_cfg,
    )

    resp: dict = {
        "message": "If an account exists for that email, password reset instructions have been issued.",
    }
    if settings.ENVIRONMENT.strip().lower() != "production" and (
        settings.ALLOW_OFFLINE_RESET_TOKEN_RESPONSE or settings.ENVIRONMENT.strip().lower() in {"development", "test"}
    ):
        resp["reset_token"] = token_str
    return resp


@router.post("/password-reset/confirm")
def confirm_password_reset(payload: PasswordResetConfirm, request: Request, db: Session = Depends(get_db)):
    ip = get_client_ip(request)
    check_rate_limit(f"pwreset_conf:{ip}", settings.RATE_LIMIT_RESET_PER_MIN * 2, 60)

    tok_hash = hash_token(payload.token.strip())
    entry = db.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == tok_hash,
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
    # Revoke all active sessions for user
    db.query(UserSession).filter(UserSession.user_id == user.id).update({"is_revoked": True})
    log_audit(db, "auth.password_reset_completed", "user", user.id, user_id=user.id, ip_address=ip)
    db.commit()
    return {"message": "Password updated successfully"}


@router.get("/roles")
def list_roles(db: Session = Depends(get_db)):
    roles = db.query(Role).order_by(Role.id).all()
    return [{"id": r.id, "name": r.name, "display_name": r.display_name, "description": r.description} for r in roles]


@router.get("/users", response_model=List[UserOut])
def list_users(
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    member_user_ids = [
        m.user_id
        for m in db.query(OrganisationMember)
        .filter(OrganisationMember.organisation_id == org.id, OrganisationMember.is_active == True)
        .all()
    ]
    users = db.query(User).options(joinedload(User.role)).filter(User.id.in_(member_user_ids)).order_by(User.id).all()
    return [UserOut(**build_user_context(u, db)) for u in users]


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def admin_create_user(
    payload: AdminUserCreate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    if payload.role_name in {"super_admin", "org_admin"} and current_user.role.name not in {"super_admin", "org_admin"}:
        raise HTTPException(status_code=403, detail="Only Super Admin or Org Admin can create admin accounts")

    check_usage_limit(db, org.id, "users", proposed_increment=1)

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
    db.add(
        OrganisationMember(
            organisation_id=org.id,
            user_id=user.id,
            role_id=role.id,
            is_default=True,
            is_active=True,
        )
    )
    log_audit(
        db,
        "admin.user_created",
        "user",
        user.id,
        user_id=current_user.id,
        details={"role": role.name, "organisation_id": org.id},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(user)
    return UserOut(**build_user_context(user, db))
