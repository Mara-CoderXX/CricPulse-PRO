from datetime import datetime, timezone
from decimal import Decimal
import json
from typing import List, Optional
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_client_ip, get_current_user, require_roles
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import rate_limiter
from app.models.auth import User
from app.models.commercial import Addon, Edition, PaymentTransaction
from app.models.tenant import Organisation
from app.services.email_service import (
    render_cricpulse_email,
    send_staff_invite_email,
    send_transactional_email,
    snapshot_email_config,
)
from app.services.entitlements import evaluate_organisation_entitlements, get_current_organisation
from app.services.payments import (
    compute_item_amount_paise,
    create_razorpay_order,
    create_stripe_checkout_session,
    evaluate_and_price_cart,
    fetch_stripe_checkout_session,
    fulfill_paid_transaction,
    validate_addon_prerequisites_for_org,
    verify_razorpay_checkout_signature,
    verify_razorpay_webhook_signature,
    verify_stripe_webhook_signature,
)

router = APIRouter(prefix="/payments", tags=["Payments & Billing"])
settings = get_settings()


class CustomerCheckoutCreateRequest(BaseModel):
    purchase_type: str = Field(..., pattern="^(edition|addon|renewal)$")
    item_code: str = Field(..., min_length=2, max_length=80)
    billing_cycle: str = Field("monthly", pattern="^(monthly|annual|one_time)$")
    provider: str = Field("razorpay", pattern="^(razorpay|stripe)$")


class PublicCheckoutCreateRequest(BaseModel):
    buyer_name: str = Field(..., min_length=2, max_length=150)
    buyer_email: str = Field(..., min_length=4, max_length=255)
    organisation_name: str = Field(..., min_length=2, max_length=200)
    org_type: str = "local_organiser"
    edition_code: str = Field(..., min_length=2, max_length=80)
    billing_cycle: str = Field("monthly", pattern="^(monthly|annual)$")
    provider: str = Field("razorpay", pattern="^(razorpay|stripe)$")


class CheckoutVerifyRequest(BaseModel):
    transaction_uid: str = Field(..., min_length=4, max_length=64)
    provider: str = Field("razorpay", pattern="^(razorpay|stripe)$")
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None
    razorpay_signature: Optional[str] = None
    stripe_session_id: Optional[str] = None


class CustomerCartRequest(BaseModel):
    edition_code: Optional[str] = None
    addon_codes: List[str] = Field(default_factory=list)
    billing_cycle: str = Field("monthly", pattern="^(monthly|annual)$")
    provider: str = Field("razorpay", pattern="^(razorpay|stripe)$")


class PublicCartCheckoutRequest(BaseModel):
    buyer_name: str = Field(..., min_length=2, max_length=150)
    buyer_email: str = Field(..., min_length=4, max_length=255)
    organisation_name: str = Field(..., min_length=2, max_length=200)
    org_type: str = "local_organiser"
    edition_code: str = Field(..., min_length=2, max_length=80)
    addon_codes: List[str] = Field(default_factory=list)
    billing_cycle: str = Field("monthly", pattern="^(monthly|annual)$")
    provider: str = Field("razorpay", pattern="^(razorpay|stripe)$")


class CartPreviewRequest(BaseModel):
    edition_code: Optional[str] = None
    addon_codes: List[str] = Field(default_factory=list)
    billing_cycle: str = Field("monthly", pattern="^(monthly|annual)$")


def _dispatch_fulfillment_emails(
    background_tasks: BackgroundTasks,
    result: dict,
    app_url: str,
    email_cfg: dict,
) -> None:
    if result.get("already_fulfilled"):
        return
    buyer_email = result.get("buyer_email")
    if not buyer_email:
        return

    item_name = result.get("item_name") or "Subscription"
    amount_inr = result.get("amount_inr") or 0
    txn_uid = result.get("transaction_uid")
    body = (
        f"<p>Hi <strong>{result.get('buyer_name') or 'Customer'}</strong>,</p>"
        f"<p>Your payment for <strong>{item_name}</strong> ({amount_inr:,.2f} INR) is verified.</p>"
        f"<p>Transaction Reference: <code>{txn_uid}</code></p>"
    )
    background_tasks.add_task(
        send_transactional_email,
        buyer_email,
        f"CricPulse Payment Receipt · {txn_uid}",
        render_cricpulse_email("Payment Confirmed", body),
        None,
        email_cfg,
    )

    setup_tok = result.get("setup_reset_token")
    if setup_tok and result.get("created_org_name"):
        background_tasks.add_task(
            send_staff_invite_email,
            buyer_email,
            result.get("buyer_name") or "Admin",
            result["created_org_name"],
            "Organisation Admin",
            result.get("created_org_admin_username") or "admin",
            setup_tok,
            app_url,
            email_cfg,
        )


def _ensure_provider_configured(provider: str) -> None:
    if provider == "razorpay" and not settings.razorpay_configured:
        raise HTTPException(
            status_code=503,
            detail="Razorpay checkout is not configured on this server yet.",
        )
    if provider == "stripe" and not settings.stripe_configured:
        raise HTTPException(
            status_code=503,
            detail="Stripe checkout is not configured on this server yet.",
        )


def _create_provider_order(
    db: Session,
    txn: PaymentTransaction,
    item_name: str,
    return_path: str,
) -> dict:
    if txn.provider == "razorpay":
        if not settings.razorpay_configured:
            raise HTTPException(
                status_code=503,
                detail="Razorpay checkout is not configured on this server yet.",
            )
        order = create_razorpay_order(
            amount_paise=int(txn.amount_paise),
            receipt=txn.transaction_uid,
            notes={"transaction_uid": txn.transaction_uid, "item": item_name[:80]},
            key_id=settings.RAZORPAY_KEY_ID.strip(),
            key_secret=settings.RAZORPAY_KEY_SECRET.strip(),
        )
        txn.provider_order_id = order["id"]
        db.commit()
        return {
            "transaction_uid": txn.transaction_uid,
            "provider": "razorpay",
            "amount_paise": int(txn.amount_paise),
            "amount_inr": float(Decimal(txn.amount_paise) / Decimal("100")),
            "currency": txn.currency,
            "razorpay_key_id": settings.RAZORPAY_KEY_ID.strip(),
            "razorpay_order_id": order["id"],
            "item_name": item_name,
        }

    if txn.provider == "stripe":
        if not settings.stripe_configured:
            raise HTTPException(
                status_code=503,
                detail="Stripe checkout is not configured on this server yet.",
            )
        base = settings.APP_PUBLIC_URL.rstrip("/")
        success_url = f"{base}{return_path}?payment_status=success&provider=stripe&txn={txn.transaction_uid}&session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url = f"{base}{return_path}?payment_status=cancelled&txn={txn.transaction_uid}"
        sess = create_stripe_checkout_session(
            amount_paise=int(txn.amount_paise),
            item_name=item_name,
            customer_email=txn.buyer_email,
            transaction_uid=txn.transaction_uid,
            success_url=success_url,
            cancel_url=cancel_url,
            secret_key=settings.STRIPE_SECRET_KEY.strip(),
        )
        txn.provider_order_id = sess["id"]
        db.commit()
        return {
            "transaction_uid": txn.transaction_uid,
            "provider": "stripe",
            "amount_paise": int(txn.amount_paise),
            "amount_inr": float(Decimal(txn.amount_paise) / Decimal("100")),
            "currency": txn.currency,
            "stripe_session_id": sess["id"],
            "checkout_url": sess.get("url"),
            "item_name": item_name,
        }

    raise HTTPException(status_code=400, detail="Unsupported payment provider")


@router.get("/config")
def get_payments_config():
    return {
        "razorpay_enabled": settings.razorpay_configured,
        "razorpay_key_id": settings.RAZORPAY_KEY_ID.strip() if settings.razorpay_configured else None,
        "stripe_enabled": settings.stripe_configured,
        "any_gateway_enabled": settings.any_payment_gateway_configured,
        "currency": "INR",
    }


@router.post("/checkout/create")
def create_customer_checkout(
    payload: CustomerCheckoutCreateRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"checkout_create:{org.id}:{ip}", 20, 60)
    _ensure_provider_configured(payload.provider)

    edition = None
    addon = None
    item_name = ""
    if payload.purchase_type in {"edition", "renewal"}:
        edition = db.query(Edition).filter(Edition.code == payload.item_code).first()
        item_name = edition.name if edition else payload.item_code
    else:
        addon = db.query(Addon).filter(Addon.code == payload.item_code).first()
        if not addon:
            raise HTTPException(status_code=404, detail="Add-on not found")
        validate_addon_prerequisites_for_org(db, org.id, addon)
        item_name = addon.name

    amount_paise = compute_item_amount_paise(db, payload.purchase_type, edition, addon, payload.billing_cycle)
    txn_uid = f"PAY-{uuid.uuid4().hex[:12].upper()}"
    txn = PaymentTransaction(
        transaction_uid=txn_uid,
        organisation_id=org.id,
        user_id=current_user.id,
        purchase_type=payload.purchase_type,
        edition_id=edition.id if edition else None,
        addon_id=addon.id if addon else None,
        billing_cycle=payload.billing_cycle,
        provider=payload.provider,
        currency="INR",
        amount_paise=amount_paise,
        status="created",
        buyer_name=current_user.full_name,
        buyer_email=current_user.email,
        organisation_name=org.name,
        org_type=org.org_type,
        metadata_json={"item_code": payload.item_code},
    )
    db.add(txn)
    db.commit()
    db.refresh(txn)
    return _create_provider_order(db, txn, f"CricPulse {item_name}", return_path="/settings")


@router.post("/public/checkout/create")
def create_public_buyer_checkout(
    payload: PublicCheckoutCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"public_checkout:{ip}", 15, 60)
    _ensure_provider_configured(payload.provider)

    edition = db.query(Edition).filter(Edition.code == payload.edition_code).first()
    amount_paise = compute_item_amount_paise(db, "edition", edition, None, payload.billing_cycle)
    txn_uid = f"PAY-{uuid.uuid4().hex[:12].upper()}"
    txn = PaymentTransaction(
        transaction_uid=txn_uid,
        organisation_id=None,
        user_id=None,
        purchase_type="edition",
        edition_id=edition.id,
        addon_id=None,
        billing_cycle=payload.billing_cycle,
        provider=payload.provider,
        currency="INR",
        amount_paise=amount_paise,
        status="created",
        buyer_name=payload.buyer_name.strip(),
        buyer_email=payload.buyer_email.strip().lower(),
        organisation_name=payload.organisation_name.strip(),
        org_type=payload.org_type,
        metadata_json={"item_code": edition.code, "self_serve_buyer": True},
    )
    db.add(txn)
    db.commit()
    db.refresh(txn)
    return _create_provider_order(db, txn, f"CricPulse {edition.name}", return_path="/buyers")


@router.post("/cart/preview")
def preview_customer_cart(
    payload: CartPreviewRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    res = evaluate_and_price_cart(db, payload.edition_code, payload.addon_codes, payload.billing_cycle, organisation_id=org.id)
    return {
        "total_paise": res["total_paise"],
        "total_inr": res["total_inr"],
        "billing_cycle": res["billing_cycle"],
        "items": res["items"],
        "warnings": res["warnings"],
    }


@router.post("/public/cart/preview")
def preview_public_cart(
    payload: CartPreviewRequest,
    db: Session = Depends(get_db),
):
    res = evaluate_and_price_cart(db, payload.edition_code, payload.addon_codes, payload.billing_cycle, organisation_id=None)
    return {
        "total_paise": res["total_paise"],
        "total_inr": res["total_inr"],
        "billing_cycle": res["billing_cycle"],
        "items": res["items"],
        "warnings": res["warnings"],
    }


@router.post("/cart/checkout/create")
def create_customer_cart_checkout(
    payload: CustomerCartRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"cart_checkout:{org.id}:{ip}", 20, 60)
    _ensure_provider_configured(payload.provider)

    cart = evaluate_and_price_cart(db, payload.edition_code, payload.addon_codes, payload.billing_cycle, organisation_id=org.id)
    edition = cart["edition"]
    addons = cart["addons"]
    item_summary = " + ".join(i["name"] for i in cart["items"])
    p_type = "cart" if len(cart["items"]) > 1 else (cart["items"][0]["type"] if cart["items"] else "edition")

    txn_uid = f"PAY-{uuid.uuid4().hex[:12].upper()}"
    txn = PaymentTransaction(
        transaction_uid=txn_uid,
        organisation_id=org.id,
        user_id=current_user.id,
        purchase_type=p_type,
        edition_id=edition.id if edition else None,
        addon_id=addons[0].id if len(addons) == 1 and not edition else None,
        billing_cycle=payload.billing_cycle,
        provider=payload.provider,
        currency="INR",
        amount_paise=cart["total_paise"],
        status="created",
        buyer_name=current_user.full_name,
        buyer_email=current_user.email,
        organisation_name=org.name,
        org_type=org.org_type,
        metadata_json={"cart_items": cart["items"], "warnings": cart["warnings"]},
    )
    db.add(txn)
    db.commit()
    db.refresh(txn)
    res = _create_provider_order(db, txn, f"CricPulse {item_summary}", return_path="/settings?tab=billing")
    res["items"] = cart["items"]
    res["warnings"] = cart["warnings"]
    return res


@router.post("/public/cart/checkout/create")
def create_public_cart_checkout(
    payload: PublicCartCheckoutRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"public_cart_checkout:{ip}", 15, 60)
    _ensure_provider_configured(payload.provider)

    cart = evaluate_and_price_cart(db, payload.edition_code, payload.addon_codes, payload.billing_cycle, organisation_id=None)
    edition = cart["edition"]
    addons = cart["addons"]
    item_summary = " + ".join(i["name"] for i in cart["items"])
    p_type = "cart" if len(cart["items"]) > 1 else "edition"

    txn_uid = f"PAY-{uuid.uuid4().hex[:12].upper()}"
    txn = PaymentTransaction(
        transaction_uid=txn_uid,
        organisation_id=None,
        user_id=None,
        purchase_type=p_type,
        edition_id=edition.id if edition else None,
        addon_id=addons[0].id if len(addons) == 1 and not edition else None,
        billing_cycle=payload.billing_cycle,
        provider=payload.provider,
        currency="INR",
        amount_paise=cart["total_paise"],
        status="created",
        buyer_name=payload.buyer_name.strip(),
        buyer_email=payload.buyer_email.strip().lower(),
        organisation_name=payload.organisation_name.strip(),
        org_type=payload.org_type,
        metadata_json={"cart_items": cart["items"], "warnings": cart["warnings"], "self_serve_buyer": True},
    )
    db.add(txn)
    db.commit()
    db.refresh(txn)
    res = _create_provider_order(db, txn, f"CricPulse {item_summary}", return_path="/buyers")
    res["items"] = cart["items"]
    res["warnings"] = cart["warnings"]
    return res


@router.post("/checkout/verify")
def verify_checkout(
    payload: CheckoutVerifyRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"checkout_verify:{ip}", 30, 60)

    txn = db.query(PaymentTransaction).filter(PaymentTransaction.transaction_uid == payload.transaction_uid).first()
    if not txn:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if txn.provider != payload.provider:
        raise HTTPException(status_code=400, detail="Provider mismatch for transaction")

    email_cfg = snapshot_email_config(db)
    if payload.provider == "razorpay":
        if not settings.razorpay_configured:
            raise HTTPException(status_code=503, detail="Razorpay is not configured")
        order_id = payload.razorpay_order_id or txn.provider_order_id or ""
        payment_id = (payload.razorpay_payment_id or "").strip()
        sig = (payload.razorpay_signature or "").strip()
        if not order_id or order_id != txn.provider_order_id:
            raise HTTPException(status_code=400, detail="Order ID mismatch")
        if not verify_razorpay_checkout_signature(order_id, payment_id, sig, settings.RAZORPAY_KEY_SECRET.strip()):
            raise HTTPException(status_code=400, detail="Invalid Razorpay payment signature")
        res = fulfill_paid_transaction(db, txn, provider_payment_id=payment_id, provider_signature=sig, ip_address=ip)
        _dispatch_fulfillment_emails(background_tasks, res, settings.APP_PUBLIC_URL, email_cfg)
        return res

    if payload.provider == "stripe":
        if not settings.stripe_configured:
            raise HTTPException(status_code=503, detail="Stripe is not configured")
        sess_id = payload.stripe_session_id or txn.provider_order_id or ""
        if not sess_id or sess_id != txn.provider_order_id:
            raise HTTPException(status_code=400, detail="Stripe session mismatch")
        sess = fetch_stripe_checkout_session(sess_id, settings.STRIPE_SECRET_KEY.strip())
        if sess.get("payment_status") != "paid":
            raise HTTPException(status_code=400, detail=f"Stripe payment not completed ({sess.get('payment_status')})")
        payment_id = str(sess.get("payment_intent") or sess_id)
        res = fulfill_paid_transaction(db, txn, provider_payment_id=payment_id, ip_address=ip)
        _dispatch_fulfillment_emails(background_tasks, res, settings.APP_PUBLIC_URL, email_cfg)
        return res

    raise HTTPException(status_code=400, detail="Unsupported provider")


@router.post("/webhook/{provider}")
async def payment_webhook(
    provider: str,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    ip = get_client_ip(request)
    email_cfg = snapshot_email_config(db)

    if provider == "razorpay":
        secret = (settings.RAZORPAY_WEBHOOK_SECRET or settings.RAZORPAY_KEY_SECRET).strip()
        sig = request.headers.get("X-Razorpay-Signature", "")
        if not verify_razorpay_webhook_signature(raw_body, sig, secret):
            raise HTTPException(status_code=401, detail="Invalid Razorpay webhook signature")
        event = json.loads(raw_body.decode("utf-8"))
        ev_name = event.get("event", "")
        pay_entity = (((event.get("payload") or {}).get("payment") or {}).get("entity") or {})
        order_id = pay_entity.get("order_id")
        payment_id = pay_entity.get("id")
        if not order_id:
            return {"ok": True, "ignored": True}
        txn = db.query(PaymentTransaction).filter(PaymentTransaction.provider_order_id == order_id).first()
        if not txn:
            return {"ok": True, "ignored": True}
        if ev_name in {"payment.captured", "order.paid"} and payment_id:
            res = fulfill_paid_transaction(db, txn, provider_payment_id=payment_id, provider_signature=sig, ip_address=ip)
            _dispatch_fulfillment_emails(background_tasks, res, settings.APP_PUBLIC_URL, email_cfg)
            return {"ok": True, "fulfilled": not res.get("already_fulfilled")}
        if ev_name == "payment.failed" and txn.status == "created":
            txn.status = "failed"
            db.commit()
            return {"ok": True, "status": "failed"}
        return {"ok": True}

    if provider == "stripe":
        secret = settings.STRIPE_WEBHOOK_SECRET.strip()
        sig = request.headers.get("Stripe-Signature", "")
        if not verify_stripe_webhook_signature(raw_body, sig, secret):
            raise HTTPException(status_code=401, detail="Invalid Stripe webhook signature")
        event = json.loads(raw_body.decode("utf-8"))
        ev_name = event.get("type", "")
        obj = ((event.get("data") or {}).get("object") or {})
        sess_id = obj.get("id")
        if not sess_id:
            return {"ok": True, "ignored": True}
        txn = db.query(PaymentTransaction).filter(PaymentTransaction.provider_order_id == sess_id).first()
        if not txn:
            return {"ok": True, "ignored": True}
        if ev_name == "checkout.session.completed" and obj.get("payment_status") == "paid":
            pay_id = str(obj.get("payment_intent") or sess_id)
            res = fulfill_paid_transaction(db, txn, provider_payment_id=pay_id, ip_address=ip)
            _dispatch_fulfillment_emails(background_tasks, res, settings.APP_PUBLIC_URL, email_cfg)
            return {"ok": True, "fulfilled": not res.get("already_fulfilled")}
        if ev_name == "checkout.session.async_payment_failed" and txn.status == "created":
            txn.status = "failed"
            db.commit()
            return {"ok": True, "status": "failed"}
        return {"ok": True}

    raise HTTPException(status_code=404, detail="Unknown payment provider")


@router.get("/history")
def get_org_payment_history(
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    org: Organisation = Depends(get_current_organisation),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(PaymentTransaction)
        .options(joinedload(PaymentTransaction.edition), joinedload(PaymentTransaction.addon))
        .filter(PaymentTransaction.organisation_id == org.id)
        .order_by(PaymentTransaction.id.desc())
        .limit(100)
        .all()
    )
    return [
        {
            "transaction_uid": r.transaction_uid,
            "purchase_type": r.purchase_type,
            "item_name": r.edition.name if r.edition else (r.addon.name if r.addon else "Subscription"),
            "billing_cycle": r.billing_cycle,
            "provider": r.provider,
            "amount_inr": float(Decimal(r.amount_paise) / Decimal("100")),
            "currency": r.currency,
            "status": r.status,
            "provider_payment_id": r.provider_payment_id,
            "paid_at": r.paid_at.isoformat() if r.paid_at else None,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]
