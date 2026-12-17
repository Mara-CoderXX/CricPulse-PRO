from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional
import uuid
import bcrypt
import jwt
from app.core.config import get_settings

settings = get_settings()


# Streamlined 5-role RBAC matrix
ROLE_DEFINITIONS: Dict[str, Dict] = {
    "super_admin": {
        "display_name": "Super Admin",
        "description": "Complete platform control: subscriptions, tournaments, users, backups, and user guide.",
        "permissions": ["*"],
    },
    "operator": {
        "display_name": "Operator",
        "description": "Unified tournament operations: auctioneer controls, queue, undo, approvals, and OBS broadcast.",
        "permissions": [
            "tournament.manage", "team.approve", "team.manage", "player.approve",
            "player.manage", "auction.configure", "auction.control", "auction.conduct",
            "auction.queue", "auction.undo", "auction.pause", "auction.next",
            "auction.bid.manual", "auction.sold", "auction.unsold",
            "registration.review", "broadcast.control", "reports.view", "audit.view",
        ],
    },
    "team": {
        "display_name": "Team",
        "description": "Franchise owner & authorised bidder: manage team, purse, squad, sub-bidders, and live bidding.",
        "permissions": [
            "team.register", "team.self.manage", "team.bidder.nominate",
            "auction.bid.place", "auction.view", "reports.view.team",
        ],
    },
    "player": {
        "display_name": "Player",
        "description": "Register profile, upload stats/photo, track approval and final auction purchase.",
        "permissions": [
            "player.register", "player.self.manage", "auction.view",
        ],
    },
    "viewer": {
        "display_name": "Viewer",
        "description": "Public read-only view of live auction, players, and franchise standings.",
        "permissions": [
            "auction.view",
        ],
    },
}


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(
    user_id: int,
    role: str,
    permissions: List[str],
    jti: Optional[str] = None,
    expires_delta: Optional[timedelta] = None,
) -> tuple[str, str, datetime]:
    token_jti = jti or str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    payload = {
        "sub": str(user_id),
        "role": role,
        "perms": permissions,
        "jti": token_jti,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    encoded = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded, token_jti, expire


def create_refresh_token(user_id: int) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    payload = {
        "sub": str(user_id),
        "jti": str(uuid.uuid4()),
        "type": "refresh",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_token(token: str) -> dict:
    return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
