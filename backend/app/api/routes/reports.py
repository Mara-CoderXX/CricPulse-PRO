from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.models.auth import User
from app.models.auction import AuctionResult, PurseTransaction
from app.models.player import Player
from app.models.system import AuditLog, Notification
from app.models.team import Team
from app.models.tenant import Organisation
from app.services.entitlements import assert_tournament_in_org, get_current_organisation

router = APIRouter(tags=["Reports & Notifications"])


@router.get("/reports/{tournament_id}/summary")
def get_tournament_reports(
    tournament_id: int,
    current_user: User = Depends(get_current_user),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    teams = (
        db.query(Team)
        .filter(Team.tournament_id == tournament_id, Team.status == "approved")
        .order_by(Team.spent_purse.desc())
        .all()
    )
    team_spending = [
        {
            "team_id": t.id,
            "team_code": t.team_code,
            "name": t.name,
            "short_name": t.short_name,
            "primary_color": t.primary_color,
            "initial_purse": float(t.initial_purse),
            "spent_purse": float(t.spent_purse),
            "remaining_purse": float(t.remaining_purse),
            "players_count": t.players_count,
            "utilization_pct": round((float(t.spent_purse) / float(t.initial_purse) * 100), 1) if float(t.initial_purse) > 0 else 0.0,
        }
        for t in teams
    ]

    # Role / category distribution
    role_rows = (
        db.query(Player.primary_role, Player.status, func.count(Player.id))
        .filter(Player.tournament_id == tournament_id)
        .group_by(Player.primary_role, Player.status)
        .all()
    )
    role_dist: dict[str, dict] = {}
    for role, status, cnt in role_rows:
        entry = role_dist.setdefault(role, {"role": role, "total": 0, "sold": 0, "unsold": 0, "remaining": 0})
        entry["total"] += cnt
        if status == "sold":
            entry["sold"] += cnt
        elif status == "unsold":
            entry["unsold"] += cnt
        elif status in {"approved", "queued", "on_auction"}:
            entry["remaining"] += cnt

    # Complete auction transaction history
    results = (
        db.query(AuctionResult)
        .filter(AuctionResult.tournament_id == tournament_id, AuctionResult.is_undone == False)
        .order_by(AuctionResult.id.desc())
        .all()
    )
    purchase_history = []
    for r in results:
        p = db.query(Player).filter(Player.id == r.player_id).first()
        t = db.query(Team).filter(Team.id == r.winning_team_id).first() if r.winning_team_id else None
        purchase_history.append({
            "id": r.id,
            "player_id": r.player_id,
            "player_code": p.player_code if p else "",
            "player_name": p.full_name if p else "Unknown",
            "primary_role": p.primary_role if p else "",
            "winning_team_id": r.winning_team_id,
            "winning_team_name": t.name if t else None,
            "winning_team_short": t.short_name if t else None,
            "base_price": float(r.base_price),
            "final_price": float(r.final_price),
            "status": r.status,
            "created_at": r.created_at.isoformat(),
        })

    purse_ledger = (
        db.query(PurseTransaction)
        .filter(PurseTransaction.tournament_id == tournament_id)
        .order_by(PurseTransaction.id.desc())
        .limit(100)
        .all()
    )
    ledger_out = []
    for tx in purse_ledger:
        t = db.query(Team).filter(Team.id == tx.team_id).first()
        ledger_out.append({
            "id": tx.id,
            "team_name": t.name if t else "",
            "team_short": t.short_name if t else "",
            "transaction_type": tx.transaction_type,
            "amount": float(tx.amount),
            "balance_before": float(tx.balance_before),
            "balance_after": float(tx.balance_after),
            "description": tx.description,
            "created_at": tx.created_at.isoformat(),
        })

    return {
        "team_spending": team_spending,
        "role_distribution": list(role_dist.values()),
        "purchase_history": purchase_history,
        "purse_ledger": ledger_out,
    }


@router.get("/reports/{tournament_id}/audit-logs")
def get_audit_logs(
    tournament_id: int,
    limit: int = 100,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    assert_tournament_in_org(db, tournament_id, org.id)
    logs = (
        db.query(AuditLog)
        .filter(
            (AuditLog.tournament_id == tournament_id)
            | ((AuditLog.tournament_id.is_(None)) & (AuditLog.organisation_id == org.id))
        )
        .order_by(AuditLog.id.desc())
        .limit(min(limit, 300))
        .all()
    )
    out = []
    for log in logs:
        u = db.query(User).filter(User.id == log.user_id).first() if log.user_id else None
        out.append({
            "id": log.id,
            "action": log.action,
            "entity_type": log.entity_type,
            "entity_id": log.entity_id,
            "user_name": u.full_name if u else "System",
            "user_email": u.email if u else None,
            "details": log.details_json,
            "ip_address": log.ip_address,
            "created_at": log.created_at.isoformat(),
        })
    return out


@router.get("/notifications")
def list_notifications(
    unread_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Notification).filter(Notification.user_id == current_user.id)
    if unread_only:
        q = q.filter(Notification.is_read == False)
    items = q.order_by(Notification.created_at.desc()).limit(50).all()
    return [
        {
            "id": n.id,
            "title": n.title,
            "message": n.message,
            "category": n.category,
            "is_read": n.is_read,
            "link": n.link,
            "created_at": n.created_at.isoformat(),
        }
        for n in items
    ]


@router.patch("/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == current_user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    db.commit()
    return {"ok": True}


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == False).update({"is_read": True})
    db.commit()
    return {"ok": True}
