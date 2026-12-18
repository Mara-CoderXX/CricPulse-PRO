from typing import Callable, List, Optional
from fastapi import Depends, HTTPException, Request, WebSocket, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.rate_limit import get_client_ip, rate_limiter
from app.core.security import decode_token
from app.models.auth import RolePermission, User, UserOAuthAccount, UserSession
from app.models.player import Player
from app.models.team import Team, TeamBidder
from app.models.tenant import Organisation, OrganisationMember, UserPreference

bearer_scheme = HTTPBearer(auto_error=False)
SAFE_HTTP_METHODS = {"GET", "HEAD", "OPTIONS"}


def check_rate_limit(key: str, max_requests: int, window_seconds: int) -> None:
    rate_limiter.check(key, max_requests, window_seconds)


def get_user_permissions(user: User, db: Session) -> List[str]:
    if not user.role:
        return []
    if user.role.name in {"super_admin", "org_admin"}:
        return ["*"]
    perms = (
        db.query(RolePermission)
        .options(joinedload(RolePermission.permission))
        .filter(RolePermission.role_id == user.role_id)
        .all()
    )
    return [rp.permission.code for rp in perms if rp.permission]


def build_user_context(user: User, db: Session) -> dict:
    perms = get_user_permissions(user, db)
    team = db.query(Team).filter(Team.owner_user_id == user.id).first()
    if not team:
        bidder = db.query(TeamBidder).filter(TeamBidder.user_id == user.id, TeamBidder.is_active == True).first()
        if bidder:
            team = db.query(Team).filter(Team.id == bidder.team_id).first()
    player = db.query(Player).filter(Player.user_id == user.id).first()

    member = (
        db.query(OrganisationMember)
        .filter(OrganisationMember.user_id == user.id, OrganisationMember.is_active == True)
        .order_by(OrganisationMember.is_default.desc(), OrganisationMember.id.asc())
        .first()
    )
    org = db.query(Organisation).filter(Organisation.id == member.organisation_id).first() if member else None
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    effective_mode = (pref.interface_mode if pref and pref.interface_mode else None) or (
        org.default_interface_mode if org else "simple"
    )
    oauth_rows = db.query(UserOAuthAccount.provider).filter(UserOAuthAccount.user_id == user.id).all()
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "full_name": user.full_name,
        "phone": user.phone,
        "role_name": user.role.name if user.role else "viewer",
        "role_display_name": user.role.display_name if user.role else "Viewer",
        "permissions": perms,
        "is_active": user.is_active,
        "is_verified": user.is_verified,
        "team_id": team.id if team else None,
        "team_name": team.name if team else None,
        "player_id": player.id if player else None,
        "organisation_id": org.id if org else None,
        "organisation_name": org.name if org else None,
        "organisation_status": org.status if org else None,
        "interface_mode": effective_mode,
        "onboarding_completed": org.onboarding_completed if org else True,
        "locale": pref.locale if pref and pref.locale else "en-IN",
        "timezone": pref.timezone if pref and pref.timezone else "Asia/Kolkata",
        "oauth_providers": sorted({row[0] for row in oauth_rows}),
        "created_at": user.created_at,
    }


def _extract_customer_token_from_request(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials],
) -> tuple[Optional[str], bool]:
    """Returns (token, came_from_cookie)."""
    if credentials and credentials.credentials:
        return credentials.credentials, False
    cookie_token = request.cookies.get("cricpulse_access")
    if cookie_token:
        return cookie_token, True
    return None, False


def _verify_customer_token(token: str, db: Session) -> User:
    try:
        payload = decode_token(token, expected_audience="customer")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token")

    if payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")

    jti = payload.get("jti")
    if jti:
        session = db.query(UserSession).filter(UserSession.jti == jti).first()
        if not session or session.is_revoked:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been logged out")

    try:
        user_id = int(payload.get("sub", 0))
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication subject")

    user = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.id == user_id)
        .first()
    )
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive or not found")
    return user


def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    token, from_cookie = _extract_customer_token_from_request(request, credentials)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required",
        )
    if from_cookie and request.method.upper() not in SAFE_HTTP_METHODS:
        csrf_cookie = request.cookies.get("cricpulse_csrf")
        csrf_header = request.headers.get("X-CSRF-Token")
        if not csrf_cookie or not csrf_header or csrf_cookie != csrf_header:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF verification failed")
    return _verify_customer_token(token, db)


def get_current_user_optional(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    token, _ = _extract_customer_token_from_request(request, credentials)
    if not token:
        return None
    try:
        return _verify_customer_token(token, db)
    except HTTPException:
        return None


def authenticate_websocket(websocket: WebSocket, db: Session) -> Optional[User]:
    """Authenticate WebSocket prior to accept() via query param, Authorization header, or cookie."""
    token = websocket.query_params.get("token")
    if not token:
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            token = auth_header.split(" ", 1)[1].strip()
    if not token:
        token = websocket.cookies.get("cricpulse_access")
    if not token:
        return None
    try:
        return _verify_customer_token(token, db)
    except HTTPException:
        return None


def require_roles(*allowed_roles: str) -> Callable:
    def dependency(current_user: User = Depends(get_current_user)) -> User:
        role_name = current_user.role.name if current_user.role else ""
        if role_name in {"super_admin", "org_admin"} or role_name in allowed_roles:
            return current_user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{role_name}' does not have access to this resource",
        )
    return dependency


def require_permissions(*required_perms: str) -> Callable:
    def dependency(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        perms = get_user_permissions(current_user, db)
        if "*" in perms or any(p in perms for p in required_perms):
            return current_user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions for this operation",
        )
    return dependency
