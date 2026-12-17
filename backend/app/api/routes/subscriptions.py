from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import io
import secrets
from typing import List, Optional
import zipfile
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
import httpx
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, get_current_user_optional, require_roles
from app.core.config import get_settings
from app.core.database import get_db
from app.models.auth import User
from app.models.subscription import SubscriptionLicense, SubscriptionPlan
from app.schemas.schemas import (
    ActivateLicenseRequest,
    CheckoutOrderVerifyRequest,
    PurchaseSubscriptionRequest,
)
from app.services.email_service import get_config_value, send_license_receipt_email
from app.services.utils import log_audit

router = APIRouter(tags=["Subscriptions & Seller"])
settings = get_settings()


def _serialize_plan(p: SubscriptionPlan) -> dict:
    return {
        "id": p.id,
        "code": p.code,
        "name": p.name,
        "tagline": p.tagline,
        "price_inr": float(p.price_inr),
        "duration_days": p.duration_days,
        "max_tournaments": p.max_tournaments,
        "max_teams": p.max_teams,
        "max_players": p.max_players,
        "features": p.features_json or [],
        "is_popular": p.is_popular,
    }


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
        "plan_name": plan.name if plan else "Custom",
        "buyer_name": lic.buyer_name,
        "buyer_email": lic.buyer_email,
        "organization_name": lic.organization_name,
        "amount_paid_inr": float(lic.amount_paid_inr),
        "payment_reference": lic.payment_reference,
        "status": "expired" if (lic.status == "active" and exp <= now) else lic.status,
        "is_valid": is_valid,
        "days_remaining": days_left,
        "activated_by_user_id": lic.activated_by_user_id,
        "remember_token": lic.remember_token,
        "device_label": lic.device_label,
        "activated_at": lic.activated_at.isoformat() if lic.activated_at else None,
        "expires_at": exp.isoformat(),
        "created_at": lic.created_at.isoformat() if lic.created_at else None,
        "limits": {
            "max_tournaments": plan.max_tournaments if plan else 10,
            "max_teams": plan.max_teams if plan else 20,
            "max_players": plan.max_players if plan else 500,
        },
    }


def get_active_server_license(db: Session, user: Optional[User] = None, remember_token: Optional[str] = None) -> Optional[SubscriptionLicense]:
    now = datetime.now(timezone.utc)
    q = db.query(SubscriptionLicense).filter(SubscriptionLicense.status == "active")
    if remember_token:
        lic = q.filter(SubscriptionLicense.remember_token == remember_token).first()
        if lic:
            exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
            if exp > now:
                return lic
    if user:
        lic = q.filter(SubscriptionLicense.activated_by_user_id == user.id).order_by(SubscriptionLicense.expires_at.desc()).first()
        if lic:
            exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
            if exp > now:
                return lic
    # Fallback to active server-wide license bound to this installation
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
            detail="Active CricPulse Pro subscription required. Super Admin must purchase or activate a plan on /seller.",
        )
    return lic


@router.get("/subscriptions/plans")
def list_plans(db: Session = Depends(get_db)):
    plans = db.query(SubscriptionPlan).order_by(SubscriptionPlan.price_inr.asc()).all()
    return [_serialize_plan(p) for p in plans]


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
        } if owner else None,
    }


@router.post("/seller/purchase", status_code=status.HTTP_201_CREATED)
def purchase_subscription(
    payload: PurchaseSubscriptionRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == payload.plan_code).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Subscription plan not found")

    now = datetime.now(timezone.utc)
    key = f"CRIC-{plan.code.upper()[:4]}-{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
    remember_tok = secrets.token_urlsafe(32)
    pay_ref = f"PAY-{secrets.token_hex(5).upper()}"

    target_user_id = current_user.id if current_user else None
    if not target_user_id:
        matched = db.query(User).filter(User.email == payload.buyer_email.lower()).first()
        if matched:
            target_user_id = matched.id

    lic = SubscriptionLicense(
        license_key=key,
        plan_id=plan.id,
        buyer_name=payload.buyer_name.strip(),
        buyer_email=payload.buyer_email.lower(),
        organization_name=payload.organization_name.strip(),
        payment_reference=pay_ref,
        amount_paid_inr=plan.price_inr,
        status="active",
        activated_by_user_id=target_user_id,
        remember_token=remember_tok,
        device_label=payload.device_label or "Primary Auction Server",
        activated_at=now if target_user_id else None,
        expires_at=now + timedelta(days=plan.duration_days),
    )
    db.add(lic)
    log_audit(
        db,
        "subscription.purchased",
        "subscription_license",
        key,
        user_id=target_user_id,
        details={"plan": plan.code, "amount": float(plan.price_inr)},
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(lic)
    email_res = send_license_receipt_email(
        payload.buyer_email.lower(),
        payload.buyer_name.strip(),
        payload.organization_name.strip(),
        plan.name,
        key,
        float(plan.price_inr),
        db=db,
    )
    data = _serialize_license(lic, plan)
    data["email_receipt"] = email_res
    return data


@router.get("/seller/payment-config")
def get_seller_payment_config(db: Session = Depends(get_db)):
    rzp_id = get_config_value(db, "razorpay_key_id")
    rzp_secret = get_config_value(db, "razorpay_key_secret")
    return {
        "razorpay_configured": bool(rzp_id and rzp_secret),
        "razorpay_key_id": rzp_id if (rzp_id and rzp_secret) else None,
        "resend_configured": bool(get_config_value(db, "resend_api_key")),
    }


@router.post("/seller/checkout/create-order")
def create_checkout_order(payload: PurchaseSubscriptionRequest, db: Session = Depends(get_db)):
    """Create a Razorpay order when RAZORPAY_KEY_ID/SECRET are configured, else return sandbox checkout config."""
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == payload.plan_code).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Subscription plan not found")

    amount_paise = int(float(plan.price_inr) * 100)
    rzp_id = get_config_value(db, "razorpay_key_id")
    rzp_secret = get_config_value(db, "razorpay_key_secret")

    if rzp_id and rzp_secret:
        resp = httpx.post(
            "https://api.razorpay.com/v1/orders",
            auth=(rzp_id, rzp_secret),
            json={
                "amount": amount_paise,
                "currency": "INR",
                "receipt": f"cric_{plan.code}_{secrets.token_hex(4)}",
                "notes": {
                    "plan_code": plan.code,
                    "organization": payload.organization_name,
                    "buyer_email": payload.buyer_email,
                },
            },
            timeout=10.0,
        )
        if resp.status_code not in (200, 201):
            raise HTTPException(status_code=502, detail=f"Razorpay order creation failed: {resp.text}")
        order_data = resp.json()
        return {
            "gateway": "razorpay",
            "mode": "live",
            "key_id": rzp_id,
            "order_id": order_data["id"],
            "amount_paise": amount_paise,
            "currency": "INR",
            "plan_name": plan.name,
        }

    return {
        "gateway": "razorpay_sandbox",
        "mode": "sandbox",
        "key_id": "rzp_test_sandbox",
        "order_id": f"order_sandbox_{secrets.token_hex(6)}",
        "amount_paise": amount_paise,
        "currency": "INR",
        "plan_name": plan.name,
    }


@router.post("/seller/checkout/verify", status_code=status.HTTP_201_CREATED)
def verify_checkout_payment(
    payload: CheckoutOrderVerifyRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == payload.plan_code).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Subscription plan not found")

    rzp_secret = get_config_value(db, "razorpay_key_secret")
    if rzp_secret:
        expected = hmac.new(
            rzp_secret.encode("utf-8"),
            f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, payload.razorpay_signature):
            raise HTTPException(status_code=400, detail="Invalid Razorpay payment signature")

    now = datetime.now(timezone.utc)
    key = f"CRIC-{plan.code.upper()[:4]}-{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
    remember_tok = secrets.token_urlsafe(32)
    target_user_id = current_user.id if current_user else None
    if not target_user_id:
        matched = db.query(User).filter(User.email == payload.buyer_email.lower()).first()
        if matched:
            target_user_id = matched.id

    lic = SubscriptionLicense(
        license_key=key,
        plan_id=plan.id,
        buyer_name=payload.buyer_name.strip(),
        buyer_email=payload.buyer_email.lower(),
        organization_name=payload.organization_name.strip(),
        payment_reference=payload.razorpay_payment_id,
        amount_paid_inr=plan.price_inr,
        status="active",
        activated_by_user_id=target_user_id,
        remember_token=remember_tok,
        device_label=payload.device_label or "Oracle Cloud / Primary Server",
        activated_at=now if target_user_id else None,
        expires_at=now + timedelta(days=plan.duration_days),
    )
    db.add(lic)
    log_audit(db, "subscription.payment_verified", "subscription_license", key, user_id=target_user_id, details={"order_id": payload.razorpay_order_id}, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(lic)

    email_res = send_license_receipt_email(
        payload.buyer_email.lower(),
        payload.buyer_name.strip(),
        payload.organization_name.strip(),
        plan.name,
        key,
        float(plan.price_inr),
        db=db,
    )
    data = _serialize_license(lic, plan)
    data["email_receipt"] = email_res
    return data


@router.post("/subscriptions/activate")
def activate_license(
    payload: ActivateLicenseRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
):
    lic = db.query(SubscriptionLicense).filter(SubscriptionLicense.license_key == payload.license_key.strip().upper()).first()
    if not lic:
        raise HTTPException(status_code=404, detail="Invalid license key")
    if lic.status != "active":
        raise HTTPException(status_code=400, detail=f"License is {lic.status}")

    now = datetime.now(timezone.utc)
    exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
    if exp <= now:
        lic.status = "expired"
        db.commit()
        raise HTTPException(status_code=400, detail="License key has expired")

    lic.activated_by_user_id = current_user.id
    lic.activated_at = now
    lic.device_label = payload.device_label or lic.device_label
    if not lic.remember_token:
        lic.remember_token = secrets.token_urlsafe(32)

    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    log_audit(db, "subscription.activated", "subscription_license", lic.license_key, user_id=current_user.id, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(lic)
    return _serialize_license(lic, plan)


@router.get("/seller/licenses")
def list_seller_licenses(
    current_user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
):
    licenses = db.query(SubscriptionLicense).order_by(SubscriptionLicense.id.desc()).all()
    plans = {p.id: p for p in db.query(SubscriptionPlan).all()}
    total_revenue = sum(float(l.amount_paid_inr) for l in licenses)
    return {
        "total_revenue_inr": total_revenue,
        "total_licenses": len(licenses),
        "active_licenses": sum(1 for l in licenses if l.status == "active"),
        "licenses": [_serialize_license(l, plans.get(l.plan_id)) for l in licenses],
    }


@router.patch("/seller/licenses/{license_id}/toggle")
def toggle_license_status(
    license_id: int,
    current_user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
):
    lic = db.query(SubscriptionLicense).filter(SubscriptionLicense.id == license_id).first()
    if not lic:
        raise HTTPException(status_code=404, detail="License not found")
    lic.status = "revoked" if lic.status == "active" else "active"
    db.commit()
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    return _serialize_license(lic, plan)


@router.get("/seller/bundle/{license_key}")
def download_software_bundle(license_key: str, db: Session = Depends(get_db)):
    """Generate a self-contained Oracle Cloud + Docker cross-platform deployment kit (.zip)."""
    from pathlib import Path

    lic = db.query(SubscriptionLicense).filter(SubscriptionLicense.license_key == license_key.strip().upper()).first()
    if not lic:
        raise HTTPException(status_code=404, detail="License key not found")
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()

    repo_root = Path(__file__).resolve().parent.parent.parent.parent.parent
    compose_path = repo_root / "docker-compose.yml"
    compose_content = compose_path.read_text() if compose_path.exists() else ""

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "ARCHITECTURE_AND_SETUP.txt",
            (
                f"CRICPULSE PRO LEAGUE OS — COMMERCIAL DEPLOYMENT KIT\n"
                f"====================================================\n"
                f"Organization: {lic.organization_name}\n"
                f"Licensed To:  {lic.buyer_name} ({lic.buyer_email})\n"
                f"Plan:         {plan.name if plan else 'Commercial'}\n"
                f"License Key:  {lic.license_key}\n"
                f"Expires At:   {lic.expires_at.isoformat()}\n\n"
                f"RECOMMENDED ARCHITECTURE (ZERO CLIENT INSTALL):\n"
                f"Host CricPulse Pro once on an Oracle Cloud Always-Free VM (24GB RAM ARM / AMD)\n"
                f"with a free DuckDNS domain + Caddy automatic HTTPS. All Mac, Windows, Android,\n"
                f"and iOS users simply open your https:// URL — enabling native Camera, Screen Share,\n"
                f"YouTube/Instagram Live Streaming, and PWA Install on every device!\n\n"
                f"QUICK DEPLOY ON ORACLE / DOCKER:\n"
                f"1. Copy this folder alongside the CricPulse repository (or set GHCR image tags).\n"
                f"2. Update Caddyfile with your free domain (e.g. myleague.duckdns.org).\n"
                f"3. Run: docker compose -f docker-compose.yml -f docker-compose.oracle.yml up -d --build\n"
            ),
        )
        zf.writestr(
            ".env",
            (
                f"ENVIRONMENT=production\n"
                f"CRICPULSE_LICENSE_KEY={lic.license_key}\n"
                f"SECRET_KEY={secrets.token_hex(24)}\n"
                f"RESEND_API_KEY=\n"
                f"EMAIL_FROM=CricPulse Pro <onboarding@resend.dev>\n"
                f"RAZORPAY_KEY_ID=\n"
                f"RAZORPAY_KEY_SECRET=\n"
            ),
        )
        if compose_content:
            zf.writestr("docker-compose.yml", compose_content)
        zf.writestr(
            "START_MAC_LINUX.sh",
            (
                "#!/usr/bin/env bash\n"
                "set -e\n"
                "SCRIPT_DIR=\"$(cd \"$(dirname \"$0\")\" && pwd)\"\n"
                "if [ -f \"$SCRIPT_DIR/scripts/start_local.sh\" ]; then\n"
                "  exec \"$SCRIPT_DIR/scripts/start_local.sh\"\n"
                "elif command -v docker >/dev/null 2>&1; then\n"
                "  docker compose up -d --build\n"
                "  echo 'CricPulse Pro is running on http://localhost'\n"
                "else\n"
                "  echo 'Install Docker Desktop or clone CricPulse repo into this folder first.'\n"
                "  exit 1\n"
                "fi\n"
            ),
        )
        zf.writestr(
            "START_WINDOWS.bat",
            (
                "@echo off\r\n"
                "where docker >nul 2>nul\r\n"
                "if %errorlevel% neq 0 (\r\n"
                "  echo Please install Docker Desktop for Windows first: https://www.docker.com/products/docker-desktop/\r\n"
                "  pause\r\n"
                "  exit /b 1\r\n"
                ")\r\n"
                "docker compose up -d --build\r\n"
                "echo CricPulse Pro is now running at http://localhost\r\n"
                "pause\r\n"
            ),
        )
        zf.writestr(
            "Caddyfile",
            (
                "# Replace with your free DuckDNS/Cloudflare domain pointed to Oracle VM IP\n"
                "your-free-domain.duckdns.org {\n"
                "    reverse_proxy frontend:80\n"
                "}\n"
            ),
        )
        zf.writestr(
            "docker-compose.oracle.yml",
            (
                "services:\n"
                "  caddy:\n"
                "    image: caddy:2-alpine\n"
                "    restart: unless-stopped\n"
                "    ports:\n"
                "      - '80:80'\n"
                "      - '443:443'\n"
                "    volumes:\n"
                "      - ./Caddyfile:/etc/caddy/Caddyfile\n"
                "      - caddy_data:/data\n"
                "volumes:\n"
                "  caddy_data:\n"
            ),
        )

    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename=CricPulse_DeployKit_{lic.license_key}.zip"},
    )

