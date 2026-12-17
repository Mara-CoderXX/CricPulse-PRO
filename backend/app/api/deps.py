from collections import defaultdict
from datetime import datetime, timezone
import time
from typing import Callable, List, Optional
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.security import decode_token
from app.models.auth import Role, RolePermission, User, UserSession
from app.models.team import Team, TeamBidder
from app.models.player import Player

bearer_scheme = HTTPBearer(auto_error=False)

# Simple in-process sliding-window rate limiter
_rate_buckets: dict[str, list[float]] = defaultdict(list)


def check_rate_limit(key: str, max_requests: int, window_seconds: int) -> None:
    now = time.monotonic()
    bucket = _rate_buckets[key]
    cutoff = now - window_seconds
    while bucket and bucket[0] < cutoff:
        bucket.pop(0)
    if len(bucket) >= max_requests:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please slow down.",
        )
    bucket.append(now)


def get_user_permissions(user: User, db: Session) -> List[str]:
    if not user.role:
        return []
    if user.role.name == "super_admin":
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
        "created_at": user.created_at,
    }


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required",
        )
    token = credentials.credentials
    try:
        payload = decode_token(token)
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token")

    if payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")

    jti = payload.get("jti")
    if jti:
        session = db.query(UserSession).filter(UserSession.jti == jti).first()
        if session and session.is_revoked:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been logged out")

    user_id = int(payload.get("sub", 0))
    user = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.id == user_id)
        .first()
    )
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive or not found")
    return user


def get_current_user_optional(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    if not credentials or not credentials.credentials:
        return None
    try:
        return get_current_user(credentials, db)
    except HTTPException:
        return None


def require_roles(*allowed_roles: str) -> Callable:
    def dependency(current_user: User = Depends(get_current_user)) -> User:
        role_name = current_user.role.name if current_user.role else ""
        if role_name == "super_admin" or role_name in allowed_roles:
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


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
