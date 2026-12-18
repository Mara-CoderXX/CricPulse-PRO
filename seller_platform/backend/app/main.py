from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import io
from pathlib import Path
import secrets
from typing import Annotated, Optional
import zipfile

import bcrypt
from fastapi import Depends, FastAPI, HTTPException, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
import httpx
import jwt
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.config import get_seller_settings
from app.models import (
    Base,
    IssuedLicense,
    SellerConfig,
    SubscriptionPlan,
    VendorAdmin,
    engine,
    get_db,
    SessionLocal,
)

settings = get_seller_settings()
bearer_scheme = HTTPBearer(auto_error=False)
EmailStr = Annotated[str, Field(..., pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
_email_logs: list[dict] = []


def get_cfg(db: Session, key: str, fallback: str = "") -> str:
    row = db.query(SellerConfig).filter(SellerConfig.key == key).first()
    if row and row.value.strip():
        return row.value.strip()
    env_val = getattr(settings, key.upper(), "")
    return (env_val or fallback).strip()


def send_seller_email(db: Session, to_email: str, subject: str, html_body: str) -> dict:
    api_key = get_cfg(db, "resend_api_key")
    email_from = get_cfg(db, "email_from", settings.EMAIL_FROM)
    if not api_key:
        rec = {
            "to": to_email,
            "subject": subject,
            "mode": "local_log",
            "status": "queued_locally",
            "detail": "Set Resend API Key in /vendor Integrations to send live emails.",
        }
        _email_logs.append(rec)
        return rec
    try:
        resp = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={"from": email_from, "to": [to_email], "subject": subject, "html": html_body},
            timeout=10.0,
        )
        rec = {
            "to": to_email,
            "subject": subject,
            "mode": "resend",
            "status": "sent" if resp.status_code in (200, 201) else "failed",
            "detail": None if resp.status_code in (200, 201) else resp.text,
        }
        _email_logs.append(rec)
        return rec
    except Exception as exc:
        rec = {"to": to_email, "subject": subject, "mode": "resend", "status": "failed", "detail": str(exc)}
        _email_logs.append(rec)
        return rec


def seed_seller_data(db: Session) -> None:
    if not db.query(VendorAdmin).filter(VendorAdmin.username == settings.DEFAULT_VENDOR_USERNAME).first():
        pw = bcrypt.hashpw(settings.DEFAULT_VENDOR_PASSWORD.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        db.add(
            VendorAdmin(
                email=settings.DEFAULT_VENDOR_EMAIL,
                username=settings.DEFAULT_VENDOR_USERNAME,
                full_name="CricPulse Vendor Owner",
                hashed_password=pw,
            )
        )

    plans_seed = [
        {
            "code": "league_standard",
            "name": "Single League Pass",
            "tagline": "Built for city & taluka-level tournaments handling multi-lakh franchise purses",
            "price_inr": 14999,
            "duration_days": 45,
            "max_tournaments": 2,
            "max_teams": 12,
            "max_players": 250,
            "features_json": [
                "Up to 2 Tournaments & 12 Franchises",
                "Real-time WebSocket Bidding & Purse Engine",
                "Match Scorer, Commentary & Points Table",
                "Built-in Broadcast Studio + Local Recording",
                "Mac, Windows, Android & iOS PWA Support",
            ],
            "is_popular": False,
        },
        {
            "code": "district_pro",
            "name": "District & City Pro",
            "tagline": "Complete commercial auction + match scorer + YouTube/Instagram live broadcast suite",
            "price_inr": 34999,
            "duration_days": 180,
            "max_tournaments": 10,
            "max_teams": 24,
            "max_players": 600,
            "features_json": [
                "Up to 10 Tournaments & 24 Franchises",
                "Built-In Live Camera Studio (Replaces OBS)",
                "Direct YouTube, Instagram & RTMP Streaming",
                "IPL-Grade Motion Graphics & Screenplays",
                "Oracle Cloud + Free Domain Deploy Kit & Backups",
            ],
            "is_popular": True,
        },
        {
            "code": "mega_enterprise",
            "name": "Premier Franchise Enterprise",
            "tagline": "Year-round multi-league license for associations, academies & broadcast agencies",
            "price_inr": 79999,
            "duration_days": 365,
            "max_tournaments": 100,
            "max_teams": 64,
            "max_players": 3000,
            "features_json": [
                "Unlimited Auctions & Matches (365 Days)",
                "PostgreSQL + Docker Production Stack",
                "All 4 Broadcast Themes + Stadium Glass UI",
                "Full Audit Logs & Immutable Purse Ledger",
                "Cross-Platform Deploy Kit + Priority License Support",
            ],
            "is_popular": False,
        },
    ]

    for item in plans_seed:
        p = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == item["code"]).first()
        if not p:
            p = SubscriptionPlan(**item)
            db.add(p)
            db.flush()
        else:
            for k, v in item.items():
                setattr(p, k, v)

    # Ensure demo license key also exists on seller server for customer-app verification
    pro = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == "district_pro").first()
    if pro and not db.query(IssuedLicense).filter(IssuedLicense.license_key == "CRIC-DIST-DEMO-2026").first():
        db.add(
            IssuedLicense(
                license_key="CRIC-DIST-DEMO-2026",
                plan_id=pro.id,
                buyer_name="Vikramaditya Rao",
                buyer_email="superadmin@cricpulse.local",
                organization_name="Metro Premier League Committee",
                payment_reference="PAY-SEED-2026",
                amount_paid_inr=34999,
                status="active",
                device_label="Primary Auction Server",
                expires_at=datetime.now(timezone.utc) + timedelta(days=180),
            )
        )
    db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_seller_data(db)
    finally:
        db.close()
    yield


app = FastAPI(title=settings.APP_NAME, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_current_vendor(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> VendorAdmin:
    if not credentials:
        raise HTTPException(status_code=401, detail="Vendor authentication required")
    try:
        payload = jwt.decode(credentials.credentials, settings.SECRET_KEY, algorithms=["HS256"])
        if payload.get("role") != "vendor_admin":
            raise HTTPException(status_code=403, detail="Vendor admin access required")
        vendor = db.query(VendorAdmin).filter(VendorAdmin.id == int(payload["sub"]), VendorAdmin.is_active == True).first()
        if not vendor:
            raise HTTPException(status_code=401, detail="Vendor not found")
        return vendor
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid or expired vendor token")


# --- Schemas ---
class VendorLoginRequest(BaseModel):
    identifier: str
    password: str


class CreateOrderRequest(BaseModel):
    plan_code: str
    buyer_name: str = Field(..., min_length=2)
    buyer_email: EmailStr
    organization_name: str = Field(..., min_length=2)
    device_label: Optional[str] = "Oracle Cloud (HTTPS)"


class VerifyCheckoutRequest(CreateOrderRequest):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class LicenseVerifyServerRequest(BaseModel):
    license_key: str
    server_url: Optional[str] = None


class ManualIssueLicenseRequest(BaseModel):
    plan_code: str
    buyer_name: str
    buyer_email: EmailStr
    organization_name: str
    payment_reference: Optional[str] = "MANUAL-INVOICE"


class VendorIntegrationsUpdate(BaseModel):
    razorpay_key_id: Optional[str] = None
    razorpay_key_secret: Optional[str] = None
    resend_api_key: Optional[str] = None
    email_from: Optional[str] = None


class TestEmailReq(BaseModel):
    to_email: EmailStr


def _serialize_license(lic: IssuedLicense, plan: Optional[SubscriptionPlan]) -> dict:
    now = datetime.now(timezone.utc)
    exp = lic.expires_at.replace(tzinfo=timezone.utc) if lic.expires_at.tzinfo is None else lic.expires_at
    days_left = max(0, (exp - now).days)
    return {
        "id": lic.id,
        "license_key": lic.license_key,
        "plan_code": plan.code if plan else "custom",
        "plan_name": plan.name if plan else "Custom",
        "buyer_name": lic.buyer_name,
        "buyer_email": lic.buyer_email,
        "organization_name": lic.organization_name,
        "payment_reference": lic.payment_reference,
        "amount_paid_inr": float(lic.amount_paid_inr),
        "status": "expired" if (lic.status == "active" and exp <= now) else lic.status,
        "is_valid": lic.status == "active" and exp > now,
        "days_remaining": days_left,
        "expires_at": exp.isoformat(),
        "duration_days": plan.duration_days if plan else 180,
        "limits": {
            "max_tournaments": plan.max_tournaments if plan else 10,
            "max_teams": plan.max_teams if plan else 24,
            "max_players": plan.max_players if plan else 600,
        },
        "created_at": lic.created_at.isoformat() if lic.created_at else None,
    }


# --- Public Storefront & License Verification Routes ---
@app.get("/api/health")
def health():
    return {"status": "ok", "service": "seller_platform"}


@app.get("/api/plans")
def list_plans(db: Session = Depends(get_db)):
    plans = db.query(SubscriptionPlan).order_by(SubscriptionPlan.price_inr.asc()).all()
    return [
        {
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
        for p in plans
    ]


@app.get("/api/payment-config")
def get_payment_config(db: Session = Depends(get_db)):
    rzp_id = get_cfg(db, "razorpay_key_id")
    rzp_secret = get_cfg(db, "razorpay_key_secret")
    return {
        "razorpay_configured": bool(rzp_id and rzp_secret),
        "razorpay_key_id": rzp_id if (rzp_id and rzp_secret) else None,
        "resend_configured": bool(get_cfg(db, "resend_api_key")),
    }


@app.post("/api/checkout/create-order")
def create_order(payload: CreateOrderRequest, db: Session = Depends(get_db)):
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == payload.plan_code).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    amount_paise = int(float(plan.price_inr) * 100)
    rzp_id = get_cfg(db, "razorpay_key_id")
    rzp_secret = get_cfg(db, "razorpay_key_secret")

    if rzp_id and rzp_secret:
        resp = httpx.post(
            "https://api.razorpay.com/v1/orders",
            auth=(rzp_id, rzp_secret),
            json={
                "amount": amount_paise,
                "currency": "INR",
                "receipt": f"cric_{plan.code}_{secrets.token_hex(4)}",
                "notes": {"plan": plan.code, "org": payload.organization_name, "email": payload.buyer_email},
            },
            timeout=10.0,
        )
        if resp.status_code not in (200, 201):
            raise HTTPException(status_code=502, detail=f"Razorpay order creation failed: {resp.text}")
        data = resp.json()
        return {
            "mode": "live",
            "key_id": rzp_id,
            "order_id": data["id"],
            "amount_paise": amount_paise,
            "currency": "INR",
            "plan_name": plan.name,
        }

    return {
        "mode": "sandbox",
        "key_id": "rzp_test_sandbox",
        "order_id": f"order_sandbox_{secrets.token_hex(6)}",
        "amount_paise": amount_paise,
        "currency": "INR",
        "plan_name": plan.name,
    }


@app.post("/api/checkout/verify", status_code=201)
def verify_checkout(payload: VerifyCheckoutRequest, db: Session = Depends(get_db)):
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == payload.plan_code).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")

    rzp_secret = get_cfg(db, "razorpay_key_secret")
    if rzp_secret:
        expected = hmac.new(
            rzp_secret.encode("utf-8"),
            f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, payload.razorpay_signature):
            raise HTTPException(status_code=400, detail="Invalid Razorpay payment signature")
    elif settings.ENVIRONMENT.lower() == "production" or not settings.ALLOW_SANDBOX_CHECKOUT:
        raise HTTPException(status_code=503, detail="Live payment gateway is not configured; sandbox checkout is disabled")

    now = datetime.now(timezone.utc)
    key = f"CRIC-{plan.code.upper()[:4]}-{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
    lic = IssuedLicense(
        license_key=key,
        plan_id=plan.id,
        buyer_name=payload.buyer_name.strip(),
        buyer_email=payload.buyer_email.lower(),
        organization_name=payload.organization_name.strip(),
        payment_reference=payload.razorpay_payment_id,
        razorpay_order_id=payload.razorpay_order_id,
        amount_paid_inr=plan.price_inr,
        status="active",
        device_label=payload.device_label,
        expires_at=now + timedelta(days=plan.duration_days),
    )
    db.add(lic)
    db.commit()
    db.refresh(lic)

    html = (
        f"<h2>CricPulse License Key: {key}</h2>"
        f"<p>Organization: <strong>{lic.organization_name}</strong></p>"
        f"<p>Plan: {plan.name} (Valid {plan.duration_days} days)</p>"
        f"<p>Paste this key into your Customer App → Administration → Subscription tab.</p>"
    )
    email_res = send_seller_email(db, lic.buyer_email, f"Your CricPulse License Key: {key}", html)
    out = _serialize_license(lic, plan)
    out["email_receipt"] = email_res
    return out


@app.post("/api/license/verify")
def server_verify_license(payload: LicenseVerifyServerRequest, db: Session = Depends(get_db)):
    """Called by Customer Tournament Servers to verify a customer's license key remotely."""
    lic = db.query(IssuedLicense).filter(IssuedLicense.license_key == payload.license_key.strip().upper()).first()
    if not lic:
        raise HTTPException(status_code=404, detail="License key not recognized by Seller Server")
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    data = _serialize_license(lic, plan)
    if not data["is_valid"]:
        raise HTTPException(status_code=403, detail=f"License is {data['status']}")
    if payload.server_url:
        lic.activated_server_url = payload.server_url
        db.commit()
    return data


@app.get("/api/bundle/{license_key}")
def download_deploy_kit(license_key: str, db: Session = Depends(get_db)):
    lic = db.query(IssuedLicense).filter(IssuedLicense.license_key == license_key.strip().upper()).first()
    if not lic:
        raise HTTPException(status_code=404, detail="License not found")
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()

    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    compose_path = repo_root / "docker-compose.yml"
    compose_content = compose_path.read_text() if compose_path.exists() else ""

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "README_DEPLOY.txt",
            (
                f"CRICPULSE CUSTOMER DEPLOY KIT\n"
                f"=============================\n"
                f"License Key:  {lic.license_key}\n"
                f"Plan:         {plan.name if plan else 'Commercial'}\n"
                f"Organization: {lic.organization_name}\n\n"
                f"1. Deploy the Customer App (backend + frontend + postgres) using docker-compose.yml.\n"
                f"2. Sign in as Super Admin -> Subscription -> Activate License Key: {lic.license_key}\n"
            ),
        )
        zf.writestr(".env", f"ENVIRONMENT=production\nSECRET_KEY={secrets.token_hex(24)}\nCRICPULSE_LICENSE_KEY={lic.license_key}\n")
        if compose_content:
            zf.writestr("docker-compose.yml", compose_content)
        zf.writestr(
            "Caddyfile",
            "your-domain.duckdns.org {\n    reverse_proxy frontend:80\n}\n",
        )
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename=CricPulse_Kit_{lic.license_key}.zip"},
    )


# --- Private Vendor Admin Routes (Strictly Seller-Side Only!) ---
@app.post("/api/vendor/login")
def vendor_login(payload: VendorLoginRequest, db: Session = Depends(get_db)):
    ident = payload.identifier.strip().lower()
    vendor = db.query(VendorAdmin).filter(or_(VendorAdmin.email == ident, VendorAdmin.username == ident)).first()
    if not vendor or not bcrypt.checkpw(payload.password.encode("utf-8"), vendor.hashed_password.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Invalid vendor credentials")
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": str(vendor.id),
            "role": "vendor_admin",
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)).timestamp()),
        },
        settings.SECRET_KEY,
        algorithm="HS256",
    )
    return {
        "access_token": token,
        "vendor": {"id": vendor.id, "email": vendor.email, "username": vendor.username, "full_name": vendor.full_name},
    }


@app.get("/api/vendor/dashboard")
def vendor_dashboard(vendor: VendorAdmin = Depends(get_current_vendor), db: Session = Depends(get_db)):
    licenses = db.query(IssuedLicense).order_by(IssuedLicense.id.desc()).all()
    plans = {p.id: p for p in db.query(SubscriptionPlan).all()}
    rzp_id = get_cfg(db, "razorpay_key_id")
    rzp_secret = get_cfg(db, "razorpay_key_secret")
    return {
        "vendor": {"id": vendor.id, "full_name": vendor.full_name, "email": vendor.email},
        "total_revenue_inr": sum(float(l.amount_paid_inr) for l in licenses),
        "total_licenses": len(licenses),
        "active_licenses": sum(1 for l in licenses if l.status == "active"),
        "licenses": [_serialize_license(l, plans.get(l.plan_id)) for l in licenses],
        "integrations": {
            "razorpay_configured": bool(rzp_id and rzp_secret),
            "razorpay_key_id_preview": f"{rzp_id[:10]}***" if rzp_id else "",
            "resend_configured": bool(get_cfg(db, "resend_api_key")),
            "email_from": get_cfg(db, "email_from", settings.EMAIL_FROM),
            "recent_emails": list(reversed(_email_logs[-20:])),
        },
    }


@app.post("/api/vendor/licenses/issue", status_code=201)
def vendor_issue_license(
    payload: ManualIssueLicenseRequest,
    vendor: VendorAdmin = Depends(get_current_vendor),
    db: Session = Depends(get_db),
):
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == payload.plan_code).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    key = f"CRIC-{plan.code.upper()[:4]}-{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
    lic = IssuedLicense(
        license_key=key,
        plan_id=plan.id,
        buyer_name=payload.buyer_name,
        buyer_email=payload.buyer_email.lower(),
        organization_name=payload.organization_name,
        payment_reference=payload.payment_reference,
        amount_paid_inr=plan.price_inr,
        status="active",
        expires_at=datetime.now(timezone.utc) + timedelta(days=plan.duration_days),
    )
    db.add(lic)
    db.commit()
    db.refresh(lic)
    return _serialize_license(lic, plan)


@app.patch("/api/vendor/licenses/{license_id}/toggle")
def vendor_toggle_license(
    license_id: int,
    vendor: VendorAdmin = Depends(get_current_vendor),
    db: Session = Depends(get_db),
):
    lic = db.query(IssuedLicense).filter(IssuedLicense.id == license_id).first()
    if not lic:
        raise HTTPException(status_code=404, detail="License not found")
    lic.status = "revoked" if lic.status == "active" else "active"
    db.commit()
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == lic.plan_id).first()
    return _serialize_license(lic, plan)


@app.post("/api/vendor/integrations")
def vendor_save_integrations(
    payload: VendorIntegrationsUpdate,
    vendor: VendorAdmin = Depends(get_current_vendor),
    db: Session = Depends(get_db),
):
    for k, v in payload.model_dump(exclude_unset=True).items():
        if v is None:
            continue
        row = db.query(SellerConfig).filter(SellerConfig.key == k).first()
        if not row:
            db.add(SellerConfig(key=k, value=v.strip()))
        else:
            row.value = v.strip()
    db.commit()
    return {"ok": True}


@app.post("/api/vendor/test-email")
def vendor_test_email(
    payload: TestEmailReq,
    vendor: VendorAdmin = Depends(get_current_vendor),
    db: Session = Depends(get_db),
):
    return send_seller_email(
        db,
        payload.to_email,
        "CricPulse Seller Server · Resend Check",
        "<p>Your Seller Platform Resend integration is active.</p>",
    )


# Serve built Seller Frontend SPA if present
SELLER_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if SELLER_DIST.exists():
    assets = SELLER_DIST / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=str(assets)), name="seller-assets")

    @app.get("/{full_path:path}")
    async def serve_seller_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = SELLER_DIST / full_path
        if candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(SELLER_DIST / "index.html")
