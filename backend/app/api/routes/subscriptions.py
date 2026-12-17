from datetime import datetime, timedelta, timezone
import secrets
from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
import httpx
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user_optional, require_roles
from app.core.config import get_settings
from app.core.database import get_db
from app.models.auth import User
from app.models.subscription import SubscriptionLicense, SubscriptionPlan
from app.schemas.schemas import ActivateLicenseRequest
from app.services.utils import log_audit

router = APIRouter(tags=["Customer Subscription"])
settings = get_settings()


def _serialize_license(lic: SubscriptionLicense, plan: Optional[SubscriptionPlan]) -> dict:
    now = datetime.now(timezone.utc)
    exp = lic.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    days_left = max(0, (exp - now).days)
    is_valid = lic.status == "active" and exp > now
    return {
        "id": lic.id,
        "license_key": lic.license_key,
        "plan_code": plan.code if plan else "custom",
        "plan_name": plan.name if plan else "Commercial License",
        "buyer_name": lic.buyer_name,
        "buyer_email": lic.buyer_email,
        "organization_name": lic.organization_name,
        "status": "expired" if (lic.status == "active" and exp <= now) else lic.status,
        "is_valid": is_valid,
        "days_remaining": days_left,
        "activated_by_user_id": lic.activated_by_user_id,
        "remember_token": lic.remember_token,
        "device_label": lic.device_label,
        "activated_at": lic.activated_at.isoformat() if lic.activated_at else None,
        "expires_at": exp.isoformat(),
    }


def get_active_server_license(
    db: Session,
    user: Optional[User] = None,
    remember_token: Optional[str] = None,
) -> Optional[SubscriptionLicense]:
    now = datetime.now(timezone.utc)
    q = db.query(SubscriptionLicense).filter(SubscriptionLicense.status == "active")
    if remember_token:
        lic = q.filter(SubscriptionLicense.remember_token == remember_token).first()
        if lic:
            exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
            if exp > now:
                return lic
    if user:
        lic = (
            q.filter(SubscriptionLicense.activated_by_user_id == user.id)
            .order_by(SubscriptionLicense.expires_at.desc())
            .first()
        )
        if lic:
            exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
            if exp > now:
                return lic
    lic = q.order_by(SubscriptionLicense.expires_at.desc()).first()
    if lic:
        exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
        if exp > now:
            return lic
    return None


def require_active_subscription(db: Session, user: Optional[User] = None) -> SubscriptionLicense:
    lic = get_active_server_license(db, user=user)
    if not lic:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Active license required. Super Admin must activate a valid license key purchased from the Seller Store.",
        )
    return lic


@router.get("/subscriptions/status")
def get_subscription_status(
    x_remember_token: Optional[str] = Header(default=None),
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    lic = get_active_server_license(db, user=current_user, remember_token=x_remember_token)
    if not lic:
        return {"has_active_subscription": False, "license": None, "remembered_user": None}
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    owner = db.query(User).filter(User.id == lic.activated_by_user_id).first() if lic.activated_by_user_id else None
    return {
        "has_active_subscription": True,
        "license": _serialize_license(lic, plan),
        "remembered_user": {
            "id": owner.id,
            "full_name": owner.full_name,
            "email": owner.email,
            "username": owner.username,
        }
        if owner
        else None,
    }


@router.post("/subscriptions/activate")
def activate_license(
    payload: ActivateLicenseRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
):
    """Verify a license key against the remote Seller Server (with local DB fallback) and bind it to Super Admin."""
    key_clean = payload.license_key.strip().upper()
    now = datetime.now(timezone.utc)

    remote_data = None
    if settings.LICENSE_SERVER_URL.strip():
        try:
            resp = httpx.post(
                f"{settings.LICENSE_SERVER_URL.rstrip('/')}/api/license/verify",
                json={"license_key": key_clean, "server_url": settings.APP_PUBLIC_URL},
                timeout=5.0,
            )
            if resp.status_code == 200:
                remote_data = resp.json()
            elif resp.status_code in (403, 404):
                raise HTTPException(status_code=resp.status_code, detail=resp.json().get("detail", "Invalid license"))
        except HTTPException:
            raise
        except Exception:
            # Offline LAN venue fallback -> check local DB license cache
            remote_data = None

    lic = db.query(SubscriptionLicense).filter(SubscriptionLicense.license_key == key_clean).first()

    if remote_data:
        plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == remote_data.get("plan_code")).first()
        if not plan:
            plan = db.query(SubscriptionPlan).first()
        exp_dt = datetime.fromisoformat(remote_data["expires_at"])
        if not lic:
            lic = SubscriptionLicense(
                license_key=key_clean,
                plan_id=plan.id,
                buyer_name=remote_data["buyer_name"],
                buyer_email=remote_data["buyer_email"],
                organization_name=remote_data["organization_name"],
                payment_reference=remote_data.get("payment_reference"),
                amount_paid_inr=remote_data.get("amount_paid_inr", 0),
                status="active",
                activated_by_user_id=current_user.id,
                remember_token=secrets.token_urlsafe(32),
                device_label=payload.device_label or "Customer Server",
                activated_at=now,
                expires_at=exp_dt,
            )
            db.add(lic)
        else:
            lic.status = "active"
            lic.expires_at = exp_dt
            lic.activated_by_user_id = current_user.id
            lic.activated_at = now
    else:
        if not lic:
            raise HTTPException(status_code=404, detail="License key not found and Seller Server unreachable")
        if lic.status != "active":
            raise HTTPException(status_code=400, detail=f"License is {lic.status}")
        exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
        if exp <= now:
            lic.status = "expired"
            db.commit()
            raise HTTPException(status_code=400, detail="License key has expired")
        lic.activated_by_user_id = current_user.id
        lic.activated_at = now
        if not lic.remember_token:
            lic.remember_token = secrets.token_urlsafe(32)

    log_audit(
        db,
        "subscription.activated",
        "subscription_license",
        key_clean,
        user_id=current_user.id,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(lic)
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    return _serialize_license(lic, plan)
