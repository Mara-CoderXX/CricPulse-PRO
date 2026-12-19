from datetime import datetime, timedelta, timezone
import secrets
from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
import httpx
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_client_ip, get_current_user, get_current_user_optional, require_roles
from app.core.config import get_settings
from app.core.database import get_db
from app.models.auth import User
from app.models.commercial import Addon, AddonFeature, Edition, EditionFeature, Feature, OrganisationSubscription
from app.models.subscription import SubscriptionLicense, SubscriptionPlan
from app.models.tenant import Organisation
from app.schemas.schemas import ActivateLicenseRequest
from app.services.entitlements import evaluate_organisation_entitlements, get_current_organisation, resolve_user_organisation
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
        "organisation_id": lic.organisation_id,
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
        org_id = None
        try:
            org = resolve_user_organisation(db, user)
            org_id = org.id
        except HTTPException:
            org_id = None
        if org_id is not None:
            lic = (
                q.filter(SubscriptionLicense.organisation_id == org_id)
                .order_by(SubscriptionLicense.expires_at.desc())
                .first()
            )
            if lic:
                exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
                if exp > now:
                    return lic
        lic = (
            q.filter(SubscriptionLicense.activated_by_user_id == user.id)
            .order_by(SubscriptionLicense.expires_at.desc())
            .first()
        )
        if lic:
            exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
            if exp > now:
                return lic
        # If user belongs to an org without any license, do not fall back to another org's license!
        if org_id is not None:
            return None

    lic = q.order_by(SubscriptionLicense.expires_at.desc()).first()
    if lic:
        exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
        if exp > now:
            return lic
    return None


def require_active_subscription(db: Session, user: Optional[User] = None) -> SubscriptionLicense:
    if user is not None:
        try:
            org = resolve_user_organisation(db, user)
            ent = evaluate_organisation_entitlements(db, org.id)
            if ent["is_active"]:
                lic = get_active_server_license(db, user=user)
                if lic:
                    return lic
                # Active OrganisationSubscription without legacy license key -> allow via synthetic check
                return SubscriptionLicense(
                    organisation_id=org.id,
                    license_key=f"ORG-SUB-{ent['subscription_id']}",
                    plan_id=1,
                    buyer_name=user.full_name,
                    buyer_email=user.email,
                    organization_name=org.name,
                    status="active",
                    expires_at=datetime.now(timezone.utc) + timedelta(days=max(1, ent["days_remaining"])),
                )
        except HTTPException:
            pass

    lic = get_active_server_license(db, user=user)
    if not lic:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Active license or subscription required. Contact your Seller Control Centre or activate a valid license key.",
        )
    return lic


@router.get("/subscriptions/status")
def get_subscription_status(
    x_remember_token: Optional[str] = Header(default=None),
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    lic = get_active_server_license(db, user=current_user, remember_token=x_remember_token)
    ent = None
    if current_user:
        try:
            org = resolve_user_organisation(db, current_user)
            ent = evaluate_organisation_entitlements(db, org.id)
        except HTTPException:
            ent = None
    if not lic:
        return {
            "has_active_subscription": bool(ent and ent["is_active"]),
            "license": None,
            "remembered_user": None,
            "entitlements": ent,
        }
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    owner = db.query(User).filter(User.id == lic.activated_by_user_id).first() if lic.activated_by_user_id else None
    is_active = bool(ent["is_active"]) if ent is not None else True
    return {
        "has_active_subscription": is_active,
        "license": _serialize_license(lic, plan),
        "remembered_user": {
            "id": owner.id,
            "full_name": owner.full_name,
            "email": owner.email,
            "username": owner.username,
        }
        if owner
        else None,
        "entitlements": ent,
    }


@router.get("/subscriptions/entitlements")
def get_my_entitlements(
    current_user: User = Depends(get_current_user),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    ent = evaluate_organisation_entitlements(db, org.id)
    db.commit()
    return ent


@router.get("/subscriptions/catalogue")
def get_commercial_catalogue(db: Session = Depends(get_db)):
    """Public/customer read-only catalogue of seller-configured editions, features, and add-ons."""
    editions = (
        db.query(Edition)
        .options(joinedload(Edition.edition_features).joinedload(EditionFeature.feature))
        .filter(Edition.is_active_for_purchase == True)
        .order_by(Edition.sort_order.asc())
        .all()
    )
    addons = (
        db.query(Addon)
        .options(joinedload(Addon.addon_features).joinedload(AddonFeature.feature))
        .filter(Addon.is_active == True)
        .order_by(Addon.id.asc())
        .all()
    )
    features = db.query(Feature).filter(Feature.is_retired == False).order_by(Feature.id.asc()).all()
    return {
        "editions": [
            {
                "id": ed.id,
                "code": ed.code,
                "name": ed.name,
                "description": ed.description,
                "customer_description": ed.customer_description,
                "monthly_price_inr": float(ed.monthly_price_inr),
                "annual_price_inr": float(ed.annual_price_inr),
                "trial_days": ed.trial_days,
                "trial_enabled": ed.trial_enabled,
                "support_level": ed.support_level,
                "storage_limit_mb": ed.storage_limit_mb,
                "limits": ed.limits_json,
                "features": [ef.feature.key for ef in ed.edition_features if ef.feature and ef.feature.is_active],
            }
            for ed in editions
        ],
        "addons": [
            {
                "id": ad.id,
                "code": ad.code,
                "name": ad.name,
                "description": ad.description,
                "monthly_price_inr": float(ad.monthly_price_inr),
                "annual_price_inr": float(ad.annual_price_inr),
                "one_time_price_inr": float(ad.one_time_price_inr),
                "billing_type": ad.billing_type,
                "dependencies": ad.dependencies_json,
                "features": [af.feature.key for af in ad.addon_features if af.feature and af.feature.is_active],
            }
            for ad in addons
        ],
        "features": [
            {
                "key": f.key,
                "name": f.name,
                "description": f.description,
                "category": f.category,
                "dependencies": f.dependencies_json,
                "is_active": f.is_active,
                "is_addon_eligible": f.is_addon_eligible,
            }
            for f in features
        ],
    }


@router.post("/subscriptions/activate")
def activate_license(
    payload: ActivateLicenseRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    """Verify a license key against the remote Seller Server (with local DB fallback) and bind it to the organisation."""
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
            remote_data = None

    lic = db.query(SubscriptionLicense).filter(SubscriptionLicense.license_key == key_clean).first()

    if remote_data:
        plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == remote_data.get("plan_code")).first()
        if not plan:
            plan = db.query(SubscriptionPlan).first()
        exp_dt = datetime.fromisoformat(remote_data["expires_at"])
        if not lic:
            lic = SubscriptionLicense(
                organisation_id=org.id,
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
            lic.organisation_id = org.id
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
        lic.organisation_id = org.id
        lic.activated_by_user_id = current_user.id
        lic.activated_at = now
        if not lic.remember_token:
            lic.remember_token = secrets.token_urlsafe(32)

    db.flush()
    # Map legacy plan codes to dynamic editions
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    edition_code_map = {
        "league_standard": "league",
        "district_pro": "professional",
        "mega_enterprise": "enterprise",
    }
    ed_code = edition_code_map.get(plan.code if plan else "", "professional")
    ed = db.query(Edition).filter(Edition.code == ed_code).first() or db.query(Edition).first()
    if ed:
        db.add(
            OrganisationSubscription(
                organisation_id=org.id,
                edition_id=ed.id,
                billing_cycle="annual",
                status="active",
                started_at=now,
                expires_at=lic.expires_at,
                grandfathered_limits_json=dict(ed.limits_json or {}),
                license_id=lic.id,
                notes=f"Activated via license key {key_clean}",
            )
        )

    log_audit(
        db,
        "subscription.activated",
        "subscription_license",
        key_clean,
        user_id=current_user.id,
        details={"organisation_id": org.id},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(lic)
    return _serialize_license(lic, plan)
