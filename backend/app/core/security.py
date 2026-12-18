from datetime import datetime, timedelta, timezone
import hashlib
from typing import Dict, List, Optional
import uuid
import bcrypt
import jwt
from app.core.config import get_settings

settings = get_settings()


# Expanded RBAC matrix preserving the 5 core roles while adding enterprise/league operational roles
ROLE_DEFINITIONS: Dict[str, Dict] = {
    "super_admin": {
        "display_name": "Super Admin",
        "description": "Complete organisation control: tournaments, teams, players, auctions, settings, and backups.",
        "permissions": ["*"],
    },
    "org_admin": {
        "display_name": "Organisation Admin",
        "description": "Full organisation administration across tournaments, settings, snapshots, and members.",
        "permissions": ["*"],
    },
    "tournament_admin": {
        "display_name": "Tournament Admin",
        "description": "Manage tournament setup, rules, approvals, fixtures, and reports.",
        "permissions": [
            "tournament.manage", "team.approve", "team.manage", "player.approve",
            "player.manage", "auction.configure", "auction.control", "auction.conduct",
            "auction.queue", "auction.undo", "auction.pause", "auction.next",
            "auction.bid.manual", "auction.sold", "auction.unsold",
            "registration.review", "match.manage", "match.score", "broadcast.control",
            "reports.view", "audit.view", "settings.basic", "settings.advanced", "auction.view",
        ],
    },
    "operator": {
        "display_name": "Operator",
        "description": "Unified tournament operations: auctioneer controls, queue, undo, approvals, scoring, and broadcast.",
        "permissions": [
            "tournament.manage", "team.approve", "team.manage", "player.approve",
            "player.manage", "auction.configure", "auction.control", "auction.conduct",
            "auction.queue", "auction.undo", "auction.pause", "auction.next",
            "auction.bid.manual", "auction.sold", "auction.unsold", "auction.view",
            "registration.review", "match.manage", "match.score", "broadcast.control",
            "reports.view", "audit.view", "settings.basic",
        ],
    },
    "auctioneer": {
        "display_name": "Auctioneer",
        "description": "Conduct live auction, call lots, confirm SOLD/UNSOLD, and control hammer flow.",
        "permissions": [
            "auction.view", "auction.conduct", "auction.pause", "auction.next",
            "auction.sold", "auction.unsold", "auction.undo",
        ],
    },
    "auction_operator": {
        "display_name": "Auction Operator",
        "description": "Operate live bidding console, manage auction queue, and place manual bids.",
        "permissions": [
            "auction.view", "auction.control", "auction.queue", "auction.pause",
            "auction.next", "auction.bid.manual", "auction.sold", "auction.unsold", "auction.undo",
        ],
    },
    "registration_manager": {
        "display_name": "Registration Manager",
        "description": "Review and approve/reject team and player registrations and CSV imports.",
        "permissions": [
            "team.approve", "team.manage", "player.approve", "player.manage",
            "registration.review", "auction.view",
        ],
    },
    "scorer": {
        "display_name": "Match Scorer",
        "description": "Manage match toss, live ball-by-ball scoring, and commentary.",
        "permissions": ["match.manage", "match.score", "auction.view"],
    },
    "broadcast_operator": {
        "display_name": "Broadcast Operator",
        "description": "Operate Broadcast Studio, OBS overlays, and RTMP streaming.",
        "permissions": ["broadcast.control", "auction.view"],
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


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_access_token(
    user_id: int,
    role: str,
    permissions: List[str],
    jti: Optional[str] = None,
    expires_delta: Optional[timedelta] = None,
    audience: str = "customer",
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
        "aud": audience,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    encoded = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded, token_jti, expire


def create_refresh_token(
    user_id: int,
    jti: Optional[str] = None,
    family_id: Optional[str] = None,
    audience: str = "customer",
) -> tuple[str, str, str, datetime]:
    refresh_jti = jti or str(uuid.uuid4())
    fam_id = family_id or str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    payload = {
        "sub": str(user_id),
        "jti": refresh_jti,
        "fam": fam_id,
        "type": "refresh",
        "aud": audience,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    encoded = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded, refresh_jti, fam_id, expire


def decode_token(token: str, expected_audience: Optional[str] = "customer") -> dict:
    if expected_audience is None:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM], options={"verify_aud": False})
    return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM], audience=expected_audience)
