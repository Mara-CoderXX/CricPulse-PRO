from datetime import datetime, timedelta, timezone
import re
from typing import Any, Dict, List, Optional
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import get_db
from app.core.logging_config import sanitize_log_data
from app.core.mfa import (
    build_totp_qr_data_uri,
    build_totp_uri,
    generate_recovery_codes,
    generate_totp_secret,
    verify_and_consume_recovery_code,
    verify_totp_code,
)
from app.core.rate_limit import get_client_ip, rate_limiter
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models.auth import Role, User
from app.models.commercial import (
    Addon,
    AddonFeature,
    CustomEntitlement,
    Edition,
    EditionFeature,
    Feature,
    OrganisationAddon,
    OrganisationSubscription,
    PaymentTransaction,
)
from app.models.seller import GlobalConfig, SalesInquiry, SellerAdmin, SellerAuditLog, SellerSession
from app.models.system import AuditLog
from app.models.tenant import Organisation, OrganisationMember, OrganisationSetting
from app.services.email_service import (
    get_email_transport_status,
    send_customer_welcome_email,
    send_transactional_email,
    snapshot_email_config,
)
from app.services.entitlements import evaluate_organisation_entitlements
from app.services.feature_registry import validate_feature_dependencies

router = APIRouter(prefix="/api/seller", tags=["Seller Control Centre"])
settings = get_settings()
seller_bearer = HTTPBearer(auto_error=False)


# --- Schemas ---
class SellerLoginRequest(BaseModel):
    identifier: str
    password: str


class SellerMfaVerifyRequest(BaseModel):
    challenge_token: str
    code: str


class SellerMfaConfirmRequest(BaseModel):
    secret: str
    code: str
    password: str


class SellerMfaReauthRequest(BaseModel):
    password: str
    code: str


class SellerReauthRequest(BaseModel):
    password: str
    totp_code: Optional[str] = None
    confirm_phrase: Optional[str] = None


class CustomerCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    org_type: str = "local_organiser"
    contact_email: str
    contact_phone: Optional[str] = None
    location: Optional[str] = None
    admin_full_name: str
    admin_username: str = Field(..., min_length=3, max_length=60)
    admin_password: str = Field(..., min_length=8, max_length=128)
    edition_code: str = "starter"
    billing_cycle: str = "trial"
    duration_days: int = 14


class CustomerStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(active|suspended)$")
    reason: Optional[str] = None


class CustomerSubscriptionUpdate(BaseModel):
    edition_code: str
    billing_cycle: str = "monthly"
    status: str = "active"
    duration_days: int = Field(30, ge=1, le=3650)
    grace_days: int = Field(0, ge=0, le=90)
    grandfather_current_limits: bool = True
    seller_override_limits: Optional[Dict[str, Any]] = None
    notes: Optional[str] = None


class CustomerAddonGrantRequest(BaseModel):
    addon_code: str
    source: str = Field("purchased", pattern="^(purchased|promotional|temporary|custom)$")
    duration_days: Optional[int] = Field(None, ge=1, le=3650)
    notes: Optional[str] = None


class CustomEntitlementRequest(BaseModel):
    feature_key: str
    enabled: bool = True
    reason: str = Field(..., min_length=3)
    duration_days: Optional[int] = Field(None, ge=1, le=3650)


class EditionUpsertRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=60)
    name: str = Field(..., min_length=2, max_length=120)
    description: str = ""
    customer_description: str = ""
    monthly_price_inr: float = Field(0, ge=0)
    annual_price_inr: float = Field(0, ge=0)
    price_tag_label: Optional[str] = Field(None, max_length=80)
    trial_days: int = Field(14, ge=0, le=365)
    trial_enabled: bool = True
    trial_claim_note: str = Field(
        "Provisioned on request via Trial Onboarding / Sales Activation",
        max_length=200,
    )
    is_active_for_purchase: bool = True
    support_level: str = "standard"
    storage_limit_mb: int = Field(512, ge=1)
    limits_json: Dict[str, Any] = Field(default_factory=dict)
    feature_keys: List[str] = Field(default_factory=list)
    sort_order: int = 10


class FeatureUpsertRequest(BaseModel):
    key: str = Field(..., min_length=2, max_length=80)
    name: str = Field(..., min_length=2, max_length=120)
    description: str = ""
    category: str = "core"
    dependencies_json: List[str] = Field(default_factory=list)
    config_schema_json: Dict[str, Any] = Field(default_factory=dict)
    is_active: bool = True
    is_addon_eligible: bool = True
    is_retired: bool = False
    confirm_impact: bool = False


class AddonUpsertRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=80)
    name: str = Field(..., min_length=2, max_length=120)
    description: str = ""
    monthly_price_inr: float = Field(0, ge=0)
    annual_price_inr: float = Field(0, ge=0)
    one_time_price_inr: float = Field(0, ge=0)
    billing_type: str = Field("recurring", pattern="^(recurring|one_time)$")
    is_active: bool = True
    dependencies_json: List[str] = Field(default_factory=list)
    feature_keys: List[str] = Field(default_factory=list)


class GlobalConfigUpdateRequest(BaseModel):
    configs: Dict[str, Any]


# --- Helpers & Auth Guard ---
def _log_seller_audit(
    db: Session,
    seller_id: Optional[int],
    action: str,
    entity_type: str,
    entity_id: Optional[Any] = None,
    target_org_id: Optional[int] = None,
    metadata: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
) -> None:
    db.add(
        SellerAuditLog(
            seller_id=seller_id,
            target_organisation_id=target_org_id,
            action=action,
            entity_type=entity_type,
            entity_id=str(entity_id) if entity_id is not None else None,
            metadata_json=sanitize_log_data(metadata or {}),
            ip_address=ip_address,
        )
    )


def get_current_seller(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(seller_bearer),
    db: Session = Depends(get_db),
) -> SellerAdmin:
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Seller authentication required")
    try:
        payload = decode_token(credentials.credentials, expected_audience="seller")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Seller token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid seller token")

    if payload.get("role") != "seller_admin" or payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Seller administrator authorization required")

    jti = payload.get("jti")
    sess = db.query(SellerSession).filter(SellerSession.jti == jti).first() if jti else None
    if not sess or sess.is_revoked:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Seller session revoked")

    seller = db.query(SellerAdmin).filter(SellerAdmin.id == int(payload["sub"]), SellerAdmin.is_active == True).first()
    if not seller:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Seller account inactive or not found")
    if seller.mfa_enabled and not sess.mfa_verified:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="MFA verification required")
    return seller


def _issue_seller_tokens(db: Session, seller: SellerAdmin, ip: str, mfa_verified: bool) -> dict:
    access_token, jti, expires_at = create_access_token(
        seller.id,
        "seller_admin",
        ["seller:*"],
        audience="seller",
    )
    refresh_token, r_jti, _, _ = create_refresh_token(seller.id, audience="seller")
    db.add(
        SellerSession(
            seller_id=seller.id,
            jti=jti,
            refresh_jti_hash=hash_token(r_jti),
            mfa_verified=mfa_verified,
            expires_at=expires_at,
            ip_address=ip,
        )
    )
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "expires_at": expires_at.isoformat(),
        "seller": {
            "id": seller.id,
            "email": seller.email,
            "username": seller.username,
            "full_name": seller.full_name,
            "mfa_enabled": seller.mfa_enabled,
        },
    }


def _verify_seller_reauth(seller: SellerAdmin, password: str, totp_code: Optional[str]) -> None:
    if not verify_password(password, seller.hashed_password):
        raise HTTPException(status_code=403, detail="Re-authentication password is incorrect")
    if seller.mfa_enabled:
        if not totp_code or not seller.mfa_secret or not verify_totp_code(seller.mfa_secret, totp_code):
            raise HTTPException(status_code=403, detail="Valid 6-digit MFA code required for this sensitive operation")


# --- Seller Authentication & MFA ---
@router.post("/auth/login")
def seller_login(payload: SellerLoginRequest, request: Request, db: Session = Depends(get_db)):
    ip = get_client_ip(request)
    rate_limiter.check(f"seller_login:{ip}", 15, 60)

    ident = payload.identifier.strip().lower()
    seller = db.query(SellerAdmin).filter(or_(SellerAdmin.email == ident, SellerAdmin.username == ident)).first()
    now = datetime.now(timezone.utc)

    if seller and seller.locked_until:
        locked_dt = seller.locked_until.replace(tzinfo=timezone.utc) if seller.locked_until.tzinfo is None else seller.locked_until
        if locked_dt > now:
            raise HTTPException(status_code=429, detail="Seller account temporarily locked due to repeated failed attempts")

    if not seller or not verify_password(payload.password, seller.hashed_password):
        if seller:
            seller.failed_attempts += 1
            if seller.failed_attempts >= 5:
                seller.locked_until = now + timedelta(minutes=15)
        _log_seller_audit(db, seller.id if seller else None, "seller.login_failed", "seller_admin", ident, ip_address=ip)
        db.commit()
        raise HTTPException(status_code=401, detail="Invalid seller credentials")

    if not seller.is_active:
        raise HTTPException(status_code=403, detail="Seller account is deactivated")

    seller.failed_attempts = 0
    seller.locked_until = None

    if seller.mfa_enabled:
        challenge_tok, _, _ = create_access_token(
            seller.id,
            "seller_mfa_challenge",
            [],
            expires_delta=timedelta(minutes=5),
            audience="seller_mfa",
        )
        _log_seller_audit(db, seller.id, "seller.login_mfa_challenge", "seller_admin", seller.id, ip_address=ip)
        db.commit()
        return {"mfa_required": True, "challenge_token": challenge_tok}

    tokens = _issue_seller_tokens(db, seller, ip, mfa_verified=True)
    _log_seller_audit(db, seller.id, "seller.login", "seller_admin", seller.id, ip_address=ip)
    db.commit()
    return {"mfa_required": False, **tokens}


@router.post("/auth/mfa/verify")
def seller_mfa_verify(payload: SellerMfaVerifyRequest, request: Request, db: Session = Depends(get_db)):
    ip = get_client_ip(request)
    rate_limiter.check(f"seller_mfa:{ip}", 10, 60)
    try:
        decoded = decode_token(payload.challenge_token, expected_audience="seller_mfa")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid or expired MFA challenge")

    seller = db.query(SellerAdmin).filter(SellerAdmin.id == int(decoded["sub"]), SellerAdmin.is_active == True).first()
    if not seller or not seller.mfa_secret:
        raise HTTPException(status_code=401, detail="Seller MFA not configured")

    ok = verify_totp_code(seller.mfa_secret, payload.code)
    used_recovery = False
    if not ok:
        ok, remaining = verify_and_consume_recovery_code(payload.code, seller.mfa_recovery_hashes_json or [])
        if ok:
            seller.mfa_recovery_hashes_json = remaining
            used_recovery = True

    if not ok:
        _log_seller_audit(db, seller.id, "seller.mfa_failed", "seller_admin", seller.id, ip_address=ip)
        db.commit()
        raise HTTPException(status_code=401, detail="Invalid MFA or recovery code")

    tokens = _issue_seller_tokens(db, seller, ip, mfa_verified=True)
    _log_seller_audit(
        db,
        seller.id,
        "seller.login_mfa_verified",
        "seller_admin",
        seller.id,
        metadata={"used_recovery_code": used_recovery},
        ip_address=ip,
    )
    db.commit()
    return {"mfa_required": False, **tokens}


@router.post("/auth/mfa/setup")
def seller_mfa_setup(seller: SellerAdmin = Depends(get_current_seller)):
    secret = generate_totp_secret()
    uri = build_totp_uri(secret, seller.email)
    return {
        "secret": secret,
        "otpauth_uri": uri,
        "qr_data_uri": build_totp_qr_data_uri(uri),
    }


@router.post("/auth/mfa/confirm")
def seller_mfa_confirm(
    payload: SellerMfaConfirmRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.password, seller.hashed_password):
        raise HTTPException(status_code=403, detail="Password verification failed")
    if not verify_totp_code(payload.secret, payload.code):
        raise HTTPException(status_code=400, detail="Invalid 6-digit authenticator code for this secret")
    plain_codes, hashed_codes = generate_recovery_codes()
    seller.mfa_enabled = True
    seller.mfa_secret = payload.secret
    seller.mfa_recovery_hashes_json = hashed_codes
    _log_seller_audit(db, seller.id, "seller.mfa_enabled", "seller_admin", seller.id, ip_address=get_client_ip(request))
    db.commit()
    return {"mfa_enabled": True, "recovery_codes": plain_codes}


@router.post("/auth/mfa/recovery-codes/regenerate")
def seller_mfa_regenerate_recovery_codes(
    payload: SellerMfaReauthRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    if not seller.mfa_enabled or not seller.mfa_secret:
        raise HTTPException(status_code=400, detail="MFA is not currently enabled on this seller account")
    if not verify_password(payload.password, seller.hashed_password):
        raise HTTPException(status_code=403, detail="Password verification failed")
    if not verify_totp_code(seller.mfa_secret, payload.code):
        raise HTTPException(status_code=401, detail="Valid 6-digit authenticator code required")
    plain_codes, hashed_codes = generate_recovery_codes()
    seller.mfa_recovery_hashes_json = hashed_codes
    _log_seller_audit(db, seller.id, "seller.mfa_recovery_regenerated", "seller_admin", seller.id, ip_address=get_client_ip(request))
    db.commit()
    return {"recovery_codes": plain_codes}


@router.post("/auth/mfa/disable")
def seller_mfa_disable(
    payload: SellerMfaReauthRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    if not seller.mfa_enabled or not seller.mfa_secret:
        raise HTTPException(status_code=400, detail="MFA is not currently enabled on this seller account")
    if not verify_password(payload.password, seller.hashed_password):
        raise HTTPException(status_code=403, detail="Password verification failed")

    ok = verify_totp_code(seller.mfa_secret, payload.code)
    used_recovery = False
    if not ok:
        ok, _ = verify_and_consume_recovery_code(payload.code, seller.mfa_recovery_hashes_json or [])
        if ok:
            used_recovery = True
    if not ok:
        raise HTTPException(status_code=401, detail="Valid 6-digit authenticator code or recovery code required")

    seller.mfa_enabled = False
    seller.mfa_secret = None
    seller.mfa_recovery_hashes_json = []
    _log_seller_audit(
        db,
        seller.id,
        "seller.mfa_disabled",
        "seller_admin",
        seller.id,
        metadata={"used_recovery_code": used_recovery},
        ip_address=ip,
    )
    db.commit()
    return {"mfa_enabled": False}


@router.get("/auth/me")
def seller_me(seller: SellerAdmin = Depends(get_current_seller)):
    return {
        "id": seller.id,
        "email": seller.email,
        "username": seller.username,
        "full_name": seller.full_name,
        "mfa_enabled": seller.mfa_enabled,
        "created_at": seller.created_at.isoformat(),
    }


@router.post("/auth/logout")
def seller_logout(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(seller_bearer),
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    if credentials and credentials.credentials:
        try:
            decoded = decode_token(credentials.credentials, expected_audience="seller")
            jti = decoded.get("jti")
            if jti:
                db.query(SellerSession).filter(SellerSession.jti == jti).update({"is_revoked": True})
        except Exception:
            pass
    _log_seller_audit(db, seller.id, "seller.logout", "seller_admin", seller.id, ip_address=get_client_ip(request))
    db.commit()
    return {"ok": True}


# --- 1. Overview ---
@router.get("/overview")
def seller_overview(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    orgs = db.query(Organisation).all()
    subs = db.query(OrganisationSubscription).options(joinedload(OrganisationSubscription.edition)).all()
    latest_sub_by_org: Dict[int, OrganisationSubscription] = {}
    for s in sorted(subs, key=lambda x: x.id):
        latest_sub_by_org[s.organisation_id] = s

    ed_dist: Dict[str, int] = {}
    active_subs = 0
    trial_customers = 0
    expired_subs = 0
    now = datetime.now(timezone.utc)
    for org in orgs:
        sub = latest_sub_by_org.get(org.id)
        if not sub:
            continue
        ed_name = sub.edition.name if sub.edition else "Unknown"
        ed_dist[ed_name] = ed_dist.get(ed_name, 0) + 1
        exp = sub.expires_at.replace(tzinfo=timezone.utc) if sub.expires_at.tzinfo is None else sub.expires_at
        if sub.status == "trialing" and exp > now:
            trial_customers += 1
            active_subs += 1
        elif sub.status in {"active", "grace"} and exp > now:
            active_subs += 1
        else:
            expired_subs += 1

    addon_rows = (
        db.query(OrganisationAddon)
        .options(joinedload(OrganisationAddon.addon))
        .filter(OrganisationAddon.status == "active")
        .all()
    )
    addon_dist: Dict[str, int] = {}
    for oa in addon_rows:
        if oa.addon:
            addon_dist[oa.addon.name] = addon_dist.get(oa.addon.name, 0) + 1

    recent_logs = db.query(SellerAuditLog).order_by(SellerAuditLog.id.desc()).limit(15).all()
    new_inquiries_count = db.query(SalesInquiry).filter(SalesInquiry.status == "new").count()
    paid_txns = db.query(PaymentTransaction).filter(PaymentTransaction.status == "paid").all()
    total_revenue_inr = round(sum(int(t.amount_paise or 0) for t in paid_txns) / 100.0, 2)
    gw_integrated = settings.any_payment_gateway_configured
    return {
        "total_customers": len(orgs),
        "active_customers": sum(1 for o in orgs if o.status == "active"),
        "suspended_organisations": sum(1 for o in orgs if o.status == "suspended"),
        "trial_customers": trial_customers,
        "active_subscriptions": active_subs,
        "expired_subscriptions": expired_subs,
        "new_inquiries_count": new_inquiries_count,
        "edition_distribution": ed_dist,
        "addon_distribution": addon_dist,
        "payment_provider_integrated": gw_integrated,
        "razorpay_configured": settings.razorpay_configured,
        "stripe_configured": settings.stripe_configured,
        "total_revenue_inr": total_revenue_inr,
        "paid_transactions_count": len(paid_txns),
        "revenue_note": (
            f"Verified gateway revenue: ₹{total_revenue_inr:,.2f} across {len(paid_txns)} settled transaction(s)."
            if (gw_integrated or paid_txns)
            else "No live payment gateway integrated; showing subscription & entitlement telemetry only."
        ),
        "system_health": {"database": "ok", "seller_mfa_enabled": seller.mfa_enabled},
        "recent_activities": [
            {
                "id": l.id,
                "action": l.action,
                "entity_type": l.entity_type,
                "entity_id": l.entity_id,
                "target_organisation_id": l.target_organisation_id,
                "metadata": l.metadata_json,
                "created_at": l.created_at.isoformat(),
            }
            for l in recent_logs
        ],
    }


# --- 2. Customer Management ---
@router.get("/customers")
def list_customers(
    search: Optional[str] = None,
    edition_code: Optional[str] = None,
    status_filter: Optional[str] = None,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    q = db.query(Organisation)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(or_(Organisation.name.ilike(term), Organisation.slug.ilike(term), Organisation.contact_email.ilike(term)))
    if status_filter in {"active", "suspended"}:
        q = q.filter(Organisation.status == status_filter)
    orgs = q.order_by(Organisation.id.desc()).all()

    out = []
    for org in orgs:
        ent = evaluate_organisation_entitlements(db, org.id)
        if edition_code and (not ent["edition"] or ent["edition"]["code"] != edition_code):
            continue
        if status_filter in {"trialing", "expired", "grace"} and ent["subscription_status"] != status_filter:
            continue
        out.append({
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "org_type": org.org_type,
            "location": org.location,
            "contact_email": org.contact_email,
            "status": org.status,
            "onboarding_completed": org.onboarding_completed,
            "edition": ent["edition"],
            "subscription_status": ent["subscription_status"],
            "billing_cycle": ent["billing_cycle"],
            "days_remaining": ent["days_remaining"],
            "active_addons": ent["active_addons"],
            "usage": ent["usage"],
            "limits": ent["limits"],
            "created_at": org.created_at.isoformat(),
        })
    return out


@router.post("/customers", status_code=201)
def create_customer(
    payload: CustomerCreateRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    ed = db.query(Edition).filter(Edition.code == payload.edition_code).first()
    if not ed:
        raise HTTPException(status_code=404, detail="Edition not found")
    role = db.query(Role).filter(Role.name == "org_admin").first() or db.query(Role).filter(Role.name == "super_admin").first()

    existing_u = db.query(User).filter(or_(User.email == payload.contact_email.lower(), User.username == payload.admin_username.lower())).first()
    if existing_u:
        raise HTTPException(status_code=409, detail="Admin email or username already exists")

    base_slug = re.sub(r"[^a-z0-9]+", "-", payload.name.lower()).strip("-") or "org"
    slug = base_slug
    idx = 1
    while db.query(Organisation).filter(Organisation.slug == slug).first():
        idx += 1
        slug = f"{base_slug}-{idx}"

    org = Organisation(
        name=payload.name.strip(),
        slug=slug,
        org_type=payload.org_type,
        location=payload.location,
        contact_email=payload.contact_email.lower(),
        contact_phone=payload.contact_phone,
        status="active",
        default_interface_mode="simple",
        onboarding_completed=False,
    )
    db.add(org)
    db.flush()
    db.add(OrganisationSetting(organisation_id=org.id, interface_mode="simple"))

    admin_user = User(
        email=payload.contact_email.lower(),
        username=payload.admin_username.lower(),
        full_name=payload.admin_full_name,
        phone=payload.contact_phone,
        hashed_password=hash_password(payload.admin_password),
        role_id=role.id,
        is_active=True,
        is_verified=True,
    )
    db.add(admin_user)
    db.flush()
    db.add(OrganisationMember(organisation_id=org.id, user_id=admin_user.id, role_id=role.id, is_default=True, is_active=True))

    now = datetime.now(timezone.utc)
    sub_status = "trialing" if payload.billing_cycle == "trial" else "active"
    db.add(
        OrganisationSubscription(
            organisation_id=org.id,
            edition_id=ed.id,
            billing_cycle=payload.billing_cycle,
            status=sub_status,
            started_at=now,
            expires_at=now + timedelta(days=payload.duration_days),
            grandfathered_limits_json=dict(ed.limits_json or {}),
        )
    )
    _log_seller_audit(
        db,
        seller.id,
        "seller.customer_created",
        "organisation",
        org.id,
        target_org_id=org.id,
        metadata={"edition": ed.code, "billing_cycle": payload.billing_cycle},
        ip_address=get_client_ip(request),
    )
    db.commit()
    email_cfg = snapshot_email_config(db)
    background_tasks.add_task(
        send_customer_welcome_email,
        admin_user.email,
        admin_user.full_name,
        org.name,
        admin_user.username,
        ed.name,
        sub_status,
        settings.APP_PUBLIC_URL,
        email_cfg,
    )
    return {"id": org.id, "slug": org.slug, "admin_username": admin_user.username}


@router.get("/customers/{org_id}")
def get_customer_detail(org_id: int, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    org = db.query(Organisation).filter(Organisation.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Customer organisation not found")
    ent = evaluate_organisation_entitlements(db, org_id)
    history = (
        db.query(OrganisationSubscription)
        .options(joinedload(OrganisationSubscription.edition))
        .filter(OrganisationSubscription.organisation_id == org_id)
        .order_by(OrganisationSubscription.id.desc())
        .all()
    )
    customs = (
        db.query(CustomEntitlement)
        .options(joinedload(CustomEntitlement.feature))
        .filter(CustomEntitlement.organisation_id == org_id)
        .order_by(CustomEntitlement.id.desc())
        .all()
    )
    return {
        "organisation": {
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "org_type": org.org_type,
            "location": org.location,
            "contact_email": org.contact_email,
            "contact_phone": org.contact_phone,
            "status": org.status,
            "default_interface_mode": org.default_interface_mode,
            "onboarding_completed": org.onboarding_completed,
            "created_at": org.created_at.isoformat(),
        },
        "entitlements": ent,
        "subscription_history": [
            {
                "id": s.id,
                "edition_code": s.edition.code if s.edition else None,
                "edition_name": s.edition.name if s.edition else None,
                "billing_cycle": s.billing_cycle,
                "status": s.status,
                "started_at": s.started_at.isoformat(),
                "expires_at": s.expires_at.isoformat(),
                "grandfathered_limits": s.grandfathered_limits_json,
                "seller_override_limits": s.seller_override_limits_json,
                "notes": s.notes,
            }
            for s in history
        ],
        "custom_entitlements": [
            {
                "id": c.id,
                "feature_key": c.feature.key if c.feature else None,
                "enabled": c.enabled,
                "reason": c.reason,
                "expires_at": c.expires_at.isoformat() if c.expires_at else None,
            }
            for c in customs
        ],
        "audit_logs": [
            {
                "id": l.id,
                "action": l.action,
                "entity_type": l.entity_type,
                "entity_id": l.entity_id,
                "details": sanitize_log_data(l.details_json),
                "created_at": l.created_at.isoformat(),
            }
            for l in db.query(AuditLog).filter(AuditLog.organisation_id == org_id).order_by(AuditLog.id.desc()).limit(50).all()
        ],
    }


@router.patch("/customers/{org_id}/status")
def update_customer_status(
    org_id: int,
    payload: CustomerStatusUpdate,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    org = db.query(Organisation).filter(Organisation.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    prev = org.status
    org.status = payload.status
    _log_seller_audit(
        db,
        seller.id,
        f"seller.customer_{payload.status}",
        "organisation",
        org.id,
        target_org_id=org.id,
        metadata={"previous": prev, "new": payload.status, "reason": payload.reason},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"id": org.id, "status": org.status}


@router.post("/customers/{org_id}/subscription/preview")
def preview_customer_subscription_change(
    org_id: int,
    payload: CustomerSubscriptionUpdate,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    org = db.query(Organisation).filter(Organisation.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    ed = (
        db.query(Edition)
        .options(joinedload(Edition.edition_features).joinedload(EditionFeature.feature))
        .filter(Edition.code == payload.edition_code)
        .first()
    )
    if not ed:
        raise HTTPException(status_code=404, detail="Edition not found")

    before_ent = evaluate_organisation_entitlements(db, org_id)
    before_feats = set(before_ent.get("enabled_features", []))

    proposed_active = payload.status in {"active", "trialing", "grace"}
    next_ed_feats = {ef.feature.key for ef in ed.edition_features if ef.feature and ef.feature.is_active and not ef.feature.is_retired} if proposed_active else set()
    # Add-on and custom entitlement features preserved if active
    for fk, src in (before_ent.get("feature_sources") or {}).items():
        if src in {"addon", "custom_grant"} and proposed_active:
            next_ed_feats.add(fk)

    fmap = {f.key: f for f in db.query(Feature).all()}
    _, _ = validate_feature_dependencies(next_ed_feats, fmap)

    current_sub = (
        db.query(OrganisationSubscription)
        .filter(OrganisationSubscription.organisation_id == org_id)
        .order_by(OrganisationSubscription.id.desc())
        .first()
    )
    gf_limits = (
        dict(current_sub.grandfathered_limits_json)
        if (current_sub and payload.grandfather_current_limits and current_sub.edition_id == ed.id and current_sub.grandfathered_limits_json)
        else dict(ed.limits_json or {})
    )
    after_limits = dict(gf_limits)
    overrides = payload.seller_override_limits or (current_sub.seller_override_limits_json if current_sub else {})
    after_limits.update(overrides or {})

    usage = before_ent.get("usage", {})
    before_limits = before_ent.get("limits", {})
    limit_changes = []
    for k in sorted(set(before_limits.keys()) | set(after_limits.keys())):
        old_v = before_limits.get(k, 0)
        new_v = after_limits.get(k, 0)
        if old_v != new_v:
            limit_changes.append({"metric": k, "before": old_v, "after": new_v})

    return {
        "before_edition": before_ent.get("edition", {}).get("name") if before_ent.get("edition") else None,
        "after_edition": ed.name,
        "before_status": before_ent.get("subscription_status"),
        "after_status": payload.status,
        "gained_features": sorted(next_ed_feats - before_feats),
        "removed_features": sorted(before_feats - next_ed_feats),
        "limit_changes": limit_changes,
        "data_preservation_notice": "Changing editions or limits never deletes existing customer tournaments, teams, players, or historical records.",
    }


@router.patch("/customers/{org_id}/limits")
def update_customer_usage_limits(
    org_id: int,
    payload: Dict[str, Any],
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    org = db.query(Organisation).filter(Organisation.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    current_sub = (
        db.query(OrganisationSubscription)
        .filter(OrganisationSubscription.organisation_id == org_id)
        .order_by(OrganisationSubscription.id.desc())
        .first()
    )
    if not current_sub:
        raise HTTPException(status_code=404, detail="No subscription agreement found for organisation")

    allowed_metrics = {
        "max_active_tournaments",
        "max_total_tournaments",
        "max_teams_per_tournament",
        "max_players_per_tournament",
        "max_users",
        "max_storage_mb",
        "max_concurrent_matches",
        "max_broadcast_sessions",
        "api_rate_limit",
    }
    clean_overrides: Dict[str, int] = dict(current_sub.seller_override_limits_json or {})
    for k, v in (payload.get("overrides") or payload).items():
        if k not in allowed_metrics:
            continue
        if v is None or v == "":
            clean_overrides.pop(k, None)
        else:
            clean_overrides[k] = int(v)

    current_sub.seller_override_limits_json = clean_overrides
    _log_seller_audit(
        db,
        seller.id,
        "seller.usage_limits_overridden",
        "organisation_subscription",
        org_id,
        target_org_id=org_id,
        metadata={"overrides": clean_overrides},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return evaluate_organisation_entitlements(db, org_id)


@router.patch("/customers/{org_id}/subscription")
def update_customer_subscription(
    org_id: int,
    payload: CustomerSubscriptionUpdate,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    org = db.query(Organisation).filter(Organisation.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    ed = db.query(Edition).filter(Edition.code == payload.edition_code).first()
    if not ed:
        raise HTTPException(status_code=404, detail="Edition not found")

    now = datetime.now(timezone.utc)
    current_sub = (
        db.query(OrganisationSubscription)
        .filter(OrganisationSubscription.organisation_id == org_id)
        .order_by(OrganisationSubscription.id.desc())
        .first()
    )
    gf_limits = (
        dict(current_sub.grandfathered_limits_json)
        if (current_sub and payload.grandfather_current_limits and current_sub.edition_id == ed.id and current_sub.grandfathered_limits_json)
        else dict(ed.limits_json or {})
    )
    grace_dt = (now + timedelta(days=payload.duration_days + payload.grace_days)) if payload.grace_days > 0 else None

    new_sub = OrganisationSubscription(
        organisation_id=org_id,
        edition_id=ed.id,
        billing_cycle=payload.billing_cycle,
        status=payload.status,
        started_at=now,
        expires_at=now + timedelta(days=payload.duration_days),
        grace_ends_at=grace_dt,
        grandfathered_limits_json=gf_limits,
        seller_override_limits_json=payload.seller_override_limits or (current_sub.seller_override_limits_json if current_sub else {}),
        notes=payload.notes,
    )
    db.add(new_sub)
    _log_seller_audit(
        db,
        seller.id,
        "seller.subscription_updated",
        "organisation_subscription",
        org_id,
        target_org_id=org_id,
        metadata={"edition": ed.code, "status": payload.status, "billing_cycle": payload.billing_cycle},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return evaluate_organisation_entitlements(db, org_id)


@router.post("/customers/{org_id}/addons", status_code=201)
def grant_customer_addon(
    org_id: int,
    payload: CustomerAddonGrantRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    org = db.query(Organisation).filter(Organisation.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    addon = db.query(Addon).options(joinedload(Addon.addon_features).joinedload(AddonFeature.feature)).filter(Addon.code == payload.addon_code).first()
    if not addon or not addon.is_active:
        raise HTTPException(status_code=404, detail="Active add-on not found")

    ent = evaluate_organisation_entitlements(db, org_id)
    proposed_keys = set(ent["enabled_features"]) | {af.feature.key for af in addon.addon_features if af.feature}
    fmap = {f.key: f for f in db.query(Feature).all()}
    ok, missing = validate_feature_dependencies(proposed_keys, fmap)
    if not ok:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot activate add-on '{addon.name}' without missing prerequisite feature(s): {missing}",
        )

    now = datetime.now(timezone.utc)
    exp = now + timedelta(days=payload.duration_days) if payload.duration_days else None
    oa = OrganisationAddon(
        organisation_id=org_id,
        addon_id=addon.id,
        source=payload.source,
        status="active",
        starts_at=now,
        expires_at=exp,
        granted_by_seller_id=seller.id,
        notes=payload.notes,
    )
    db.add(oa)
    _log_seller_audit(
        db,
        seller.id,
        "seller.addon_granted",
        "organisation_addon",
        addon.code,
        target_org_id=org_id,
        metadata={"source": payload.source, "duration_days": payload.duration_days},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return evaluate_organisation_entitlements(db, org_id)


@router.delete("/customers/{org_id}/addons/{org_addon_id}")
def revoke_customer_addon(
    org_id: int,
    org_addon_id: int,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    oa = db.query(OrganisationAddon).filter(OrganisationAddon.id == org_addon_id, OrganisationAddon.organisation_id == org_id).first()
    if not oa:
        raise HTTPException(status_code=404, detail="Organisation add-on not found")
    oa.status = "revoked"
    _log_seller_audit(db, seller.id, "seller.addon_revoked", "organisation_addon", org_addon_id, target_org_id=org_id, ip_address=get_client_ip(request))
    db.commit()
    return evaluate_organisation_entitlements(db, org_id)


@router.post("/customers/{org_id}/custom-entitlements", status_code=201)
def set_custom_entitlement(
    org_id: int,
    payload: CustomEntitlementRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    feat = db.query(Feature).filter(Feature.key == payload.feature_key).first()
    if not feat:
        raise HTTPException(status_code=404, detail="Feature not found")
    exp = datetime.now(timezone.utc) + timedelta(days=payload.duration_days) if payload.duration_days else None
    ce = CustomEntitlement(
        organisation_id=org_id,
        feature_id=feat.id,
        enabled=payload.enabled,
        reason=payload.reason,
        expires_at=exp,
        approved_by_seller_id=seller.id,
    )
    db.add(ce)
    _log_seller_audit(
        db,
        seller.id,
        "seller.custom_entitlement_set",
        "custom_entitlement",
        feat.key,
        target_org_id=org_id,
        metadata={"enabled": payload.enabled, "reason": payload.reason},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return evaluate_organisation_entitlements(db, org_id)


@router.get("/customers/{org_id}/entitlements")
def preview_customer_entitlements(org_id: int, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    return evaluate_organisation_entitlements(db, org_id)


@router.get("/customers/{org_id}/audit-logs")
def get_customer_audit_logs(org_id: int, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    logs = db.query(AuditLog).filter(AuditLog.organisation_id == org_id).order_by(AuditLog.id.desc()).limit(100).all()
    return [
        {
            "id": l.id,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "details": sanitize_log_data(l.details_json),
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]


# --- 8. Buyer Inquiries & Trial Activation Requests ---
class InquiryStatusUpdateRequest(BaseModel):
    status: str = Field(..., pattern="^(new|contacted|provisioned|dismissed)$")


@router.get("/inquiries")
def list_sales_inquiries(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    rows = db.query(SalesInquiry).order_by(SalesInquiry.id.desc()).limit(200).all()
    return {
        "new_count": sum(1 for r in rows if r.status == "new"),
        "items": [
            {
                "id": r.id,
                "reference_id": r.reference_id,
                "full_name": r.full_name,
                "email": r.email,
                "organisation_name": r.organisation_name,
                "organisation_type": r.organisation_type,
                "interested_package": r.interested_package,
                "notes": r.notes,
                "status": r.status,
                "handled_at": r.handled_at.isoformat() if r.handled_at else None,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


class SellerTestEmailRequest(BaseModel):
    to_email: str = Field(..., min_length=4, max_length=255)


@router.get("/email-status")
def seller_email_status(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    return get_email_transport_status(db)


@router.get("/payments")
def seller_list_payments(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    rows = (
        db.query(PaymentTransaction)
        .options(joinedload(PaymentTransaction.edition), joinedload(PaymentTransaction.addon))
        .order_by(PaymentTransaction.id.desc())
        .limit(200)
        .all()
    )
    paid_total = round(sum(int(r.amount_paise or 0) for r in rows if r.status == "paid") / 100.0, 2)
    return {
        "razorpay_configured": settings.razorpay_configured,
        "stripe_configured": settings.stripe_configured,
        "total_paid_inr": paid_total,
        "items": [
            {
                "id": r.id,
                "transaction_uid": r.transaction_uid,
                "organisation_id": r.organisation_id,
                "organisation_name": r.organisation_name,
                "buyer_email": r.buyer_email,
                "purchase_type": r.purchase_type,
                "item_name": r.edition.name if r.edition else (r.addon.name if r.addon else "Subscription"),
                "billing_cycle": r.billing_cycle,
                "provider": r.provider,
                "amount_inr": round(int(r.amount_paise or 0) / 100.0, 2),
                "status": r.status,
                "provider_payment_id": r.provider_payment_id,
                "paid_at": r.paid_at.isoformat() if r.paid_at else None,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.post("/email-status/test")
def seller_send_test_email(
    payload: SellerTestEmailRequest,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    return send_transactional_email(
        payload.to_email.strip().lower(),
        "CricPulse Seller · Transactional Email Test",
        "<p>Your CricPulse Seller &amp; Platform email transport is active and reachable.</p>",
        db=db,
    )


@router.patch("/inquiries/{inquiry_id}")
def update_sales_inquiry_status(
    inquiry_id: int,
    payload: InquiryStatusUpdateRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    row = db.query(SalesInquiry).filter(SalesInquiry.id == inquiry_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Inquiry not found")
    row.status = payload.status
    row.handled_by_seller_id = seller.id
    row.handled_at = datetime.now(timezone.utc)
    _log_seller_audit(
        db,
        seller.id,
        "seller.inquiry_updated",
        "sales_inquiry",
        row.reference_id,
        metadata={"status": payload.status, "organisation_name": row.organisation_name},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"id": row.id, "reference_id": row.reference_id, "status": row.status}


# --- 3. Edition Management ---
@router.get("/editions")
def list_editions(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    editions = db.query(Edition).options(joinedload(Edition.edition_features).joinedload(EditionFeature.feature)).order_by(Edition.sort_order.asc()).all()
    return [
        {
            "id": e.id,
            "code": e.code,
            "name": e.name,
            "description": e.description,
            "customer_description": e.customer_description,
            "monthly_price_inr": float(e.monthly_price_inr),
            "annual_price_inr": float(e.annual_price_inr),
            "price_tag_label": e.price_tag_label,
            "trial_days": e.trial_days,
            "trial_enabled": e.trial_enabled,
            "trial_claim_note": e.trial_claim_note,
            "is_active_for_purchase": e.is_active_for_purchase,
            "support_level": e.support_level,
            "storage_limit_mb": e.storage_limit_mb,
            "limits_json": e.limits_json,
            "sort_order": e.sort_order,
            "feature_keys": [ef.feature.key for ef in e.edition_features if ef.feature],
        }
        for e in editions
    ]


@router.post("/editions", status_code=201)
def create_edition(payload: EditionUpsertRequest, request: Request, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    if db.query(Edition).filter(Edition.code == payload.code).first():
        raise HTTPException(status_code=409, detail="Edition code already exists")
    fmap = {f.key: f for f in db.query(Feature).all()}
    ok, missing = validate_feature_dependencies(set(payload.feature_keys), fmap)
    if not ok:
        raise HTTPException(status_code=400, detail=f"Invalid feature dependencies: {missing}")

    ed = Edition(
        code=payload.code,
        name=payload.name,
        description=payload.description,
        customer_description=payload.customer_description,
        monthly_price_inr=payload.monthly_price_inr,
        annual_price_inr=payload.annual_price_inr,
        price_tag_label=(payload.price_tag_label.strip() if payload.price_tag_label else None),
        trial_days=payload.trial_days,
        trial_enabled=payload.trial_enabled,
        trial_claim_note=payload.trial_claim_note,
        is_active_for_purchase=payload.is_active_for_purchase,
        support_level=payload.support_level,
        storage_limit_mb=payload.storage_limit_mb,
        limits_json=payload.limits_json,
        sort_order=payload.sort_order,
    )
    db.add(ed)
    db.flush()
    for fk in payload.feature_keys:
        if fk in fmap:
            db.add(EditionFeature(edition_id=ed.id, feature_id=fmap[fk].id))
    _log_seller_audit(db, seller.id, "seller.edition_created", "edition", ed.code, metadata={"name": ed.name}, ip_address=get_client_ip(request))
    db.commit()
    return {"id": ed.id, "code": ed.code, "name": ed.name}


@router.patch("/editions/{edition_id}")
def update_edition(edition_id: int, payload: EditionUpsertRequest, request: Request, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    ed = db.query(Edition).filter(Edition.id == edition_id).first()
    if not ed:
        raise HTTPException(status_code=404, detail="Edition not found")
    fmap = {f.key: f for f in db.query(Feature).all()}
    ok, missing = validate_feature_dependencies(set(payload.feature_keys), fmap)
    if not ok:
        raise HTTPException(status_code=400, detail=f"Invalid feature dependencies: {missing}")

    for field in (
        "name", "description", "customer_description", "monthly_price_inr",
        "annual_price_inr", "price_tag_label", "trial_days", "trial_enabled", "trial_claim_note",
        "is_active_for_purchase", "support_level", "storage_limit_mb", "limits_json", "sort_order",
    ):
        val = getattr(payload, field)
        if field == "price_tag_label":
            val = val.strip() if isinstance(val, str) and val.strip() else None
        setattr(ed, field, val)

    db.query(EditionFeature).filter(EditionFeature.edition_id == ed.id).delete()
    for fk in payload.feature_keys:
        if fk in fmap:
            db.add(EditionFeature(edition_id=ed.id, feature_id=fmap[fk].id))

    _log_seller_audit(db, seller.id, "seller.edition_updated", "edition", ed.code, metadata={"monthly_price_inr": payload.monthly_price_inr}, ip_address=get_client_ip(request))
    db.commit()
    return {"id": ed.id, "code": ed.code, "name": ed.name}


# --- 4. Feature Catalogue ---
@router.get("/features")
def list_features(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    feats = db.query(Feature).order_by(Feature.id.asc()).all()
    return [
        {
            "id": f.id,
            "key": f.key,
            "name": f.name,
            "description": f.description,
            "category": f.category,
            "dependencies_json": f.dependencies_json,
            "config_schema_json": f.config_schema_json,
            "is_active": f.is_active,
            "is_addon_eligible": f.is_addon_eligible,
            "is_retired": f.is_retired,
        }
        for f in feats
    ]


@router.get("/features/{feature_id}/impact")
def feature_impact_preview(feature_id: int, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    f = db.query(Feature).filter(Feature.id == feature_id).first()
    if not f:
        raise HTTPException(status_code=404, detail="Feature not found")
    ed_count = db.query(EditionFeature).filter(EditionFeature.feature_id == f.id).count()
    ad_count = db.query(AddonFeature).filter(AddonFeature.feature_id == f.id).count()
    dependent_keys = [other.key for other in db.query(Feature).all() if f.key in (other.dependencies_json or [])]
    return {
        "feature_key": f.key,
        "editions_using": ed_count,
        "addons_using": ad_count,
        "dependent_features": dependent_keys,
    }


@router.post("/features", status_code=201)
def create_feature(payload: FeatureUpsertRequest, request: Request, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    if db.query(Feature).filter(Feature.key == payload.key).first():
        raise HTTPException(status_code=409, detail="Feature key already exists")
    existing_keys = {f.key for f in db.query(Feature).all()}
    unknown_deps = [d for d in payload.dependencies_json if d not in existing_keys]
    if unknown_deps:
        raise HTTPException(status_code=400, detail=f"Unknown dependency keys: {unknown_deps}")
    f = Feature(**payload.model_dump(exclude={"confirm_impact"}))
    db.add(f)
    _log_seller_audit(db, seller.id, "seller.feature_created", "feature", f.key, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(f)
    return {"id": f.id, "key": f.key, "name": f.name}


@router.patch("/features/{feature_id}")
def update_feature(feature_id: int, payload: FeatureUpsertRequest, request: Request, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    f = db.query(Feature).filter(Feature.id == feature_id).first()
    if not f:
        raise HTTPException(status_code=404, detail="Feature not found")
    if (f.is_active and not payload.is_active) or (not f.is_retired and payload.is_retired):
        if not payload.confirm_impact:
            impact = feature_impact_preview(feature_id, seller=seller, db=db)
            raise HTTPException(
                status_code=409,
                detail={"code": "IMPACT_CONFIRMATION_REQUIRED", "message": "Global feature deactivation/retirement requires impact confirmation.", "impact": impact},
            )
    for field in ("name", "description", "category", "dependencies_json", "config_schema_json", "is_active", "is_addon_eligible", "is_retired"):
        setattr(f, field, getattr(payload, field))
    _log_seller_audit(db, seller.id, "seller.feature_updated", "feature", f.key, metadata={"is_active": f.is_active, "is_retired": f.is_retired}, ip_address=get_client_ip(request))
    db.commit()
    return {"id": f.id, "key": f.key, "is_active": f.is_active, "is_retired": f.is_retired}


# --- 5. Add-on Management ---
@router.get("/addons")
def list_addons(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    addons = db.query(Addon).options(joinedload(Addon.addon_features).joinedload(AddonFeature.feature)).order_by(Addon.id.asc()).all()
    return [
        {
            "id": a.id,
            "code": a.code,
            "name": a.name,
            "description": a.description,
            "monthly_price_inr": float(a.monthly_price_inr),
            "annual_price_inr": float(a.annual_price_inr),
            "one_time_price_inr": float(a.one_time_price_inr),
            "billing_type": a.billing_type,
            "is_active": a.is_active,
            "dependencies_json": a.dependencies_json,
            "feature_keys": [af.feature.key for af in a.addon_features if af.feature],
        }
        for a in addons
    ]


@router.post("/addons", status_code=201)
def create_addon(payload: AddonUpsertRequest, request: Request, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    if db.query(Addon).filter(Addon.code == payload.code).first():
        raise HTTPException(status_code=409, detail="Add-on code already exists")
    fmap = {f.key: f for f in db.query(Feature).all()}
    for fk in payload.feature_keys:
        if fk not in fmap:
            raise HTTPException(status_code=400, detail=f"Unknown feature key: {fk}")
        if not fmap[fk].is_addon_eligible:
            raise HTTPException(status_code=400, detail=f"Feature '{fk}' is not add-on eligible")

    ad = Addon(
        code=payload.code,
        name=payload.name,
        description=payload.description,
        monthly_price_inr=payload.monthly_price_inr,
        annual_price_inr=payload.annual_price_inr,
        one_time_price_inr=payload.one_time_price_inr,
        billing_type=payload.billing_type,
        is_active=payload.is_active,
        dependencies_json=payload.dependencies_json,
    )
    db.add(ad)
    db.flush()
    for fk in payload.feature_keys:
        db.add(AddonFeature(addon_id=ad.id, feature_id=fmap[fk].id))
    _log_seller_audit(db, seller.id, "seller.addon_created", "addon", ad.code, ip_address=get_client_ip(request))
    db.commit()
    return {"id": ad.id, "code": ad.code, "name": ad.name}


@router.patch("/addons/{addon_id}")
def update_addon(addon_id: int, payload: AddonUpsertRequest, request: Request, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    ad = db.query(Addon).filter(Addon.id == addon_id).first()
    if not ad:
        raise HTTPException(status_code=404, detail="Add-on not found")
    fmap = {f.key: f for f in db.query(Feature).all()}
    for field in ("name", "description", "monthly_price_inr", "annual_price_inr", "one_time_price_inr", "billing_type", "is_active", "dependencies_json"):
        setattr(ad, field, getattr(payload, field))
    db.query(AddonFeature).filter(AddonFeature.addon_id == ad.id).delete()
    for fk in payload.feature_keys:
        if fk in fmap:
            db.add(AddonFeature(addon_id=ad.id, feature_id=fmap[fk].id))
    _log_seller_audit(db, seller.id, "seller.addon_updated", "addon", ad.code, ip_address=get_client_ip(request))
    db.commit()
    return {"id": ad.id, "code": ad.code}


# --- 6. Global Configuration & Platform Factory Settings ---
@router.get("/global-config")
def get_global_config(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    rows = db.query(GlobalConfig).filter(GlobalConfig.is_sensitive == False).order_by(GlobalConfig.key.asc()).all()
    return {r.key: r.value_json for r in rows}


@router.put("/global-config")
def update_global_config(
    payload: GlobalConfigUpdateRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    blocked_keywords = {"secret", "password", "token", "api_key", "private_key"}
    for k, v in payload.configs.items():
        if any(b in k.lower() for b in blocked_keywords):
            raise HTTPException(status_code=400, detail=f"Secrets cannot be stored in GlobalConfig ({k})")
        row = db.query(GlobalConfig).filter(GlobalConfig.key == k).first()
        if not row:
            db.add(GlobalConfig(key=k, value_json=v if isinstance(v, dict) else {"value": v}, updated_by_seller_id=seller.id))
        else:
            row.value_json = v if isinstance(v, dict) else {"value": v}
            row.updated_by_seller_id = seller.id
    _log_seller_audit(db, seller.id, "seller.global_config_updated", "global_config", "platform", metadata={"keys": list(payload.configs.keys())}, ip_address=get_client_ip(request))
    db.commit()
    return get_global_config(seller=seller, db=db)


@router.post("/factory/reset-defaults")
def seller_factory_reset_defaults(
    payload: SellerReauthRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    _verify_seller_reauth(seller, payload.password, payload.totp_code)
    if payload.confirm_phrase != "RESET_PLATFORM_DEFAULTS":
        raise HTTPException(status_code=400, detail="Confirmation phrase 'RESET_PLATFORM_DEFAULTS' required")

    defaults = {
        "default_edition_code": {"value": "starter"},
        "default_interface_mode": {"value": "simple"},
        "maintenance_mode": {"enabled": False, "message": ""},
        "global_banner": {"enabled": False, "text": ""},
        "security_policy": {"min_password_length": 8, "require_seller_mfa_in_prod": True},
        "default_branding": {"app_name": "CricPulse Pro", "primary_color": "#00D4FF"},
    }
    for k, v in defaults.items():
        row = db.query(GlobalConfig).filter(GlobalConfig.key == k).first()
        if row:
            row.value_json = v
            row.updated_by_seller_id = seller.id
        else:
            db.add(GlobalConfig(key=k, value_json=v, updated_by_seller_id=seller.id))

    _log_seller_audit(db, seller.id, "seller.factory_defaults_restored", "global_config", "platform", ip_address=get_client_ip(request))
    db.commit()
    return {"message": "Platform default configurations restored", "configs": defaults}


# --- 7. Seller Audit Logs ---
@router.get("/audit-logs")
def get_seller_audit_logs(limit: int = 100, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    logs = db.query(SellerAuditLog).order_by(SellerAuditLog.id.desc()).limit(min(limit, 300)).all()
    return [
        {
            "id": l.id,
            "seller_id": l.seller_id,
            "target_organisation_id": l.target_organisation_id,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "metadata": sanitize_log_data(l.metadata_json),
            "ip_address": l.ip_address,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]


# --- 8. Buyer Inquiries & Trial Activation Requests ---
class InquiryStatusUpdateRequest(BaseModel):
    status: str = Field(..., pattern="^(new|contacted|provisioned|dismissed)$")


@router.get("/inquiries")
def list_sales_inquiries(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    rows = db.query(SalesInquiry).order_by(SalesInquiry.id.desc()).limit(200).all()
    return {
        "new_count": sum(1 for r in rows if r.status == "new"),
        "items": [
            {
                "id": r.id,
                "reference_id": r.reference_id,
                "full_name": r.full_name,
                "email": r.email,
                "organisation_name": r.organisation_name,
                "organisation_type": r.organisation_type,
                "interested_package": r.interested_package,
                "notes": r.notes,
                "status": r.status,
                "handled_at": r.handled_at.isoformat() if r.handled_at else None,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


class SellerTestEmailRequest(BaseModel):
    to_email: str = Field(..., min_length=4, max_length=255)


@router.get("/email-status")
def seller_email_status(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    return get_email_transport_status(db)


@router.get("/payments")
def seller_list_payments(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    rows = (
        db.query(PaymentTransaction)
        .options(joinedload(PaymentTransaction.edition), joinedload(PaymentTransaction.addon))
        .order_by(PaymentTransaction.id.desc())
        .limit(200)
        .all()
    )
    paid_total = round(sum(int(r.amount_paise or 0) for r in rows if r.status == "paid") / 100.0, 2)
    return {
        "razorpay_configured": settings.razorpay_configured,
        "stripe_configured": settings.stripe_configured,
        "total_paid_inr": paid_total,
        "items": [
            {
                "id": r.id,
                "transaction_uid": r.transaction_uid,
                "organisation_id": r.organisation_id,
                "organisation_name": r.organisation_name,
                "buyer_email": r.buyer_email,
                "purchase_type": r.purchase_type,
                "item_name": r.edition.name if r.edition else (r.addon.name if r.addon else "Subscription"),
                "billing_cycle": r.billing_cycle,
                "provider": r.provider,
                "amount_inr": round(int(r.amount_paise or 0) / 100.0, 2),
                "status": r.status,
                "provider_payment_id": r.provider_payment_id,
                "paid_at": r.paid_at.isoformat() if r.paid_at else None,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.post("/email-status/test")
def seller_send_test_email(
    payload: SellerTestEmailRequest,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    return send_transactional_email(
        payload.to_email.strip().lower(),
        "CricPulse Seller · Transactional Email Test",
        "<p>Your CricPulse Seller &amp; Platform email transport is active and reachable.</p>",
        db=db,
    )


@router.patch("/inquiries/{inquiry_id}")
def update_sales_inquiry_status(
    inquiry_id: int,
    payload: InquiryStatusUpdateRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    row = db.query(SalesInquiry).filter(SalesInquiry.id == inquiry_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Inquiry not found")
    row.status = payload.status
    row.handled_by_seller_id = seller.id
    row.handled_at = datetime.now(timezone.utc)
    _log_seller_audit(
        db,
        seller.id,
        "seller.inquiry_updated",
        "sales_inquiry",
        row.reference_id,
        metadata={"status": payload.status, "organisation_name": row.organisation_name},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"id": row.id, "reference_id": row.reference_id, "status": row.status}
