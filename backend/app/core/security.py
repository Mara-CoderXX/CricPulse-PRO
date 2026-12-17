from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional
import uuid
import bcrypt
import jwt
from app.core.config import get_settings

settings = get_settings()


# Canonical 10-role RBAC matrix
ROLE_DEFINITIONS: Dict[str, Dict] = {
    "super_admin": {
        "display_name": "Super Admin",
        "description": "Complete platform control across all tournaments, admins, settings, and logs.",
        "permissions": ["*"],
    },
    "tournament_admin": {
        "display_name": "Tournament Admin",
        "description": "Manage tournaments, approvals, categories, rules, schedules, and operators.",
        "permissions": [
            "tournament.manage", "team.approve", "team.manage", "player.approve",
            "player.manage", "auction.configure", "auction.control", "reports.view",
            "audit.view", "registration.review", "broadcast.control",
        ],
    },
    "auctioneer": {
        "display_name": "Auctioneer",
        "description": "Conduct live auction, announce bids, control bidding, declare SOLD/UNSOLD.",
        "permissions": [
            "auction.conduct", "auction.bid.manual", "auction.sold", "auction.unsold",
            "auction.next", "auction.pause", "reports.view",
        ],
    },
    "auction_operator": {
        "display_name": "Auction Operator",
        "description": "Manage live auction interface, queue, monitor bids, and undo actions.",
        "permissions": [
            "auction.conduct", "auction.queue", "auction.undo", "auction.pause",
            "auction.next", "auction.bid.manual", "auction.sold", "auction.unsold",
            "reports.view",
        ],
    },
    "team_owner": {
        "display_name": "Team Owner",
        "description": "Register and manage team, monitor purse, view squad, nominate authorised bidders.",
        "permissions": [
            "team.register", "team.self.manage", "team.bidder.nominate",
            "auction.view", "reports.view.team",
        ],
    },
    "team_bidder": {
        "display_name": "Team Bidder",
        "description": "Participate in live bidding for assigned team within available purse.",
        "permissions": [
            "auction.bid.place", "auction.view", "reports.view.team",
        ],
    },
    "player": {
        "display_name": "Player",
        "description": "Register profile, upload stats/docs, track approval and auction result.",
        "permissions": [
            "player.register", "player.self.manage", "auction.view",
        ],
    },
    "registration_manager": {
        "display_name": "Registration Manager",
        "description": "Review submitted player and team applications and verify documents.",
        "permissions": [
            "registration.review", "team.approve", "player.approve", "reports.view",
        ],
    },
    "broadcast_operator": {
        "display_name": "Broadcast Operator",
        "description": "Control OBS browser overlays, player intro, SOLD/UNSOLD and team graphics.",
        "permissions": [
            "broadcast.control", "auction.view",
        ],
    },
    "viewer": {
        "display_name": "Viewer",
        "description": "Read-only public view of live auction, players, and sold history.",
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
