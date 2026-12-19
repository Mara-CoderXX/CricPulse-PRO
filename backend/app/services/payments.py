from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hashlib
import hmac
import re
import secrets
from typing import Any, Dict, List, Optional, Set, Tuple
import uuid
import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.security import hash_password, hash_token
from app.models.auth import PasswordResetToken, Role, User
from app.models.commercial import (
    Addon,
    AddonFeature,
    Edition,
    EditionFeature,
    Feature,
    OrganisationAddon,
    OrganisationSubscription,
    PaymentTransaction,
)
from app.models.seller import SalesInquiry
from app.models.tenant import Organisation, OrganisationMember, OrganisationSetting
from app.services.entitlements import evaluate_organisation_entitlements
from app.services.feature_registry import validate_feature_dependencies
from app.services.utils import log_audit


def compute_item_amount_paise(
    db: Session,
    purchase_type: str,
    edition: Optional[Edition],
    addon: Optional[Addon],
    billing_cycle: str,
) -> int:
    if purchase_type in {"edition", "renewal"}:
        if not edition or not edition.is_active_for_purchase:
            raise HTTPException(status_code=404, detail="Edition not available for online purchase")
        raw_price = edition.annual_price_inr if billing_cycle == "annual" else edition.monthly_price_inr
        paise = int((Decimal(str(raw_price or 0)) * Decimal("100")).quantize(Decimal("1")))
        if paise <= 0:
            raise HTTPException(
                status_code=400,
                detail="This edition uses custom or zero pricing; request activation via Sales Inquiry.",
            )
        return paise

    if purchase_type == "addon":
        if not addon or not addon.is_active:
            raise HTTPException(status_code=404, detail="Add-on not available for purchase")
        if addon.billing_type == "one_time":
            raw_price = addon.one_time_price_inr or addon.monthly_price_inr
        elif billing_cycle == "one_time":
            raw_price = addon.one_time_price_inr or addon.monthly_price_inr
        elif billing_cycle == "annual":
            raw_price = addon.annual_price_inr or addon.monthly_price_inr
        else:
            raw_price = addon.monthly_price_inr
        paise = int((Decimal(str(raw_price or 0)) * Decimal("100")).quantize(Decimal("1")))
        if paise <= 0:
            raise HTTPException(status_code=400, detail="Add-on has no configured checkout price")
        return paise

    raise HTTPException(status_code=400, detail="Unsupported purchase_type")


def evaluate_and_price_cart(
    db: Session,
    edition_code: Optional[str],
    addon_codes: List[str],
    billing_cycle: str,
    organisation_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Validate cart rules: at most 1 base edition, unique non-redundant add-ons, feature overlap notices, and dependencies."""
    cleaned_edition = edition_code.strip() if edition_code and edition_code.strip() else None
    cleaned_addons = [c.strip() for c in (addon_codes or []) if c and c.strip()]

    if not cleaned_edition and not cleaned_addons:
        raise HTTPException(status_code=400, detail="Cart is empty. Select a plan or at least one add-on.")
    if organisation_id is None and not cleaned_edition:
        raise HTTPException(status_code=400, detail="New organisations must select a base package edition in their cart.")
    if len(cleaned_addons) != len(set(cleaned_addons)):
        raise HTTPException(status_code=400, detail="Duplicate add-ons are not allowed in the same cart.")

    feature_rows = db.query(Feature).filter(Feature.is_retired == False).all()
    feature_map = {f.key: f for f in feature_rows}

    active_features: Set[str] = set()
    active_addon_codes: Set[str] = set()
    if organisation_id is not None:
        ent = evaluate_organisation_entitlements(db, organisation_id)
        active_addon_codes = set(ent.get("active_addons") or [])
        if not cleaned_edition:
            active_features = set(ent.get("enabled_features") or [])

    items: List[Dict[str, Any]] = []
    warnings: List[str] = []
    total_paise = 0

    edition_obj: Optional[Edition] = None
    edition_features: Set[str] = set()
    if cleaned_edition:
        edition_obj = (
            db.query(Edition)
            .options(joinedload(Edition.edition_features).joinedload(EditionFeature.feature))
            .filter(Edition.code == cleaned_edition)
            .first()
        )
        ed_paise = compute_item_amount_paise(db, "edition", edition_obj, None, billing_cycle)
        edition_features = {
            ef.feature.key for ef in edition_obj.edition_features if ef.feature and ef.feature.is_active
        }
        total_paise += ed_paise
        items.append(
            {
                "type": "edition",
                "code": edition_obj.code,
                "name": edition_obj.name,
                "billing_cycle": billing_cycle,
                "amount_paise": ed_paise,
                "amount_inr": float(Decimal(ed_paise) / Decimal("100")),
                "feature_keys": sorted(edition_features),
            }
        )

    covered_features: Set[str] = set(active_features) | set(edition_features)
    addon_objs: List[Addon] = []

    for ad_code in cleaned_addons:
        addon = (
            db.query(Addon)
            .options(joinedload(Addon.addon_features).joinedload(AddonFeature.feature))
            .filter(Addon.code == ad_code)
            .first()
        )
        if not addon or not addon.is_active:
            raise HTTPException(status_code=404, detail=f"Add-on '{ad_code}' not available")
        if ad_code in active_addon_codes:
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "ADDON_ALREADY_ACTIVE",
                    "message": f"'{addon.name}' is already active on your organisation.",
                },
            )

        ad_feats = {af.feature.key for af in addon.addon_features if af.feature and af.feature.is_active}
        overlap = sorted(ad_feats & covered_features)
        new_feats = sorted(ad_feats - covered_features)

        if ad_feats and not new_feats:
            source_hint = f"{edition_obj.name}" if edition_obj and ad_feats.issubset(edition_features) else "your active plan or other cart items"
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "REDUNDANT_OVERLAP",
                    "message": f"'{addon.name}' is redundant because all of its features ({', '.join(overlap)}) are already included in {source_hint}.",
                    "overlapping_features": overlap,
                },
            )

        if overlap:
            warnings.append(
                f"Overlap notice for '{addon.name}': {', '.join(overlap)} already covered; purchasing unlocks {', '.join(new_feats)}."
            )

        effective_cycle = "one_time" if addon.billing_type == "one_time" else billing_cycle
        ad_paise = compute_item_amount_paise(db, "addon", None, addon, effective_cycle)
        total_paise += ad_paise
        covered_features |= ad_feats
        addon_objs.append(addon)
        items.append(
            {
                "type": "addon",
                "code": addon.code,
                "name": addon.name,
                "billing_cycle": effective_cycle,
                "amount_paise": ad_paise,
                "amount_inr": float(Decimal(ad_paise) / Decimal("100")),
                "feature_keys": sorted(ad_feats),
                "overlapping_features": overlap,
            }
        )

    # Check feature + add-on dependencies across the combined cart + existing plan
    deps_ok, missing_map = validate_feature_dependencies(covered_features, feature_map)
    for ad in addon_objs:
        req_deps = [d for d in (ad.dependencies_json or []) if d not in covered_features]
        if req_deps:
            deps_ok = False
            missing_map[ad.name] = req_deps

    if not deps_ok:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "MISSING_CART_DEPENDENCIES",
                "message": "Your cart is missing required base features for one or more add-ons.",
                "missing_dependencies": missing_map,
            },
        )

    return {
        "total_paise": total_paise,
        "total_inr": float(Decimal(total_paise) / Decimal("100")),
        "billing_cycle": billing_cycle,
        "items": items,
        "warnings": warnings,
        "edition": edition_obj,
        "addons": addon_objs,
    }


def validate_addon_prerequisites_for_org(db: Session, organisation_id: int, addon: Addon) -> None:
    ent = evaluate_organisation_entitlements(db, organisation_id)
    current_features = set(ent.get("enabled_features") or [])
    addon_feats = (
        db.query(Feature.key)
        .join(AddonFeature, AddonFeature.feature_id == Feature.id)
        .filter(AddonFeature.addon_id == addon.id)
        .all()
    )
    proposed = current_features | {row[0] for row in addon_feats}
    feature_map = {f.key: f for f in db.query(Feature).all()}
    deps_ok, missing = validate_feature_dependencies(proposed, feature_map)
    if not deps_ok:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "MISSING_ADDON_DEPENDENCIES",
                "message": "Purchase prerequisites are missing from your active plan.",
                "missing_dependencies": missing,
            },
        )


def create_razorpay_order(
    amount_paise: int,
    receipt: str,
    notes: Dict[str, str],
    key_id: str,
    key_secret: str,
) -> Dict[str, Any]:
    resp = httpx.post(
        "https://api.razorpay.com/v1/orders",
        auth=(key_id, key_secret),
        json={
            "amount": amount_paise,
            "currency": "INR",
            "receipt": receipt[:40],
            "notes": notes,
        },
        timeout=12.0,
    )
    if resp.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail=f"Razorpay order creation failed: {resp.text[:200]}")
    return resp.json()


def verify_razorpay_checkout_signature(order_id: str, payment_id: str, signature: str, key_secret: str) -> bool:
    if not order_id or not payment_id or not signature or not key_secret:
        return False
    expected = hmac.new(
        key_secret.encode("utf-8"),
        f"{order_id}|{payment_id}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def verify_razorpay_webhook_signature(raw_body: bytes, signature_header: str, webhook_secret: str) -> bool:
    if not signature_header or not webhook_secret:
        return False
    expected = hmac.new(webhook_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header.strip())


def create_stripe_checkout_session(
    amount_paise: int,
    item_name: str,
    customer_email: Optional[str],
    transaction_uid: str,
    success_url: str,
    cancel_url: str,
    secret_key: str,
) -> Dict[str, Any]:
    form_data: Dict[str, str] = {
        "mode": "payment",
        "success_url": success_url,
        "cancel_url": cancel_url,
        "client_reference_id": transaction_uid,
        "line_items[0][price_data][currency]": "inr",
        "line_items[0][price_data][unit_amount]": str(amount_paise),
        "line_items[0][price_data][product_data][name]": item_name[:120],
        "line_items[0][quantity]": "1",
        "metadata[transaction_uid]": transaction_uid,
    }
    if customer_email:
        form_data["customer_email"] = customer_email
    resp = httpx.post(
        "https://api.stripe.com/v1/checkout/sessions",
        headers={"Authorization": f"Bearer {secret_key}"},
        data=form_data,
        timeout=12.0,
    )
    if resp.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail=f"Stripe session creation failed: {resp.text[:200]}")
    return resp.json()


def fetch_stripe_checkout_session(session_id: str, secret_key: str) -> Dict[str, Any]:
    resp = httpx.get(
        f"https://api.stripe.com/v1/checkout/sessions/{session_id}",
        headers={"Authorization": f"Bearer {secret_key}"},
        timeout=12.0,
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Unable to verify Stripe Checkout session")
    return resp.json()


def verify_stripe_webhook_signature(
    raw_body: bytes,
    sig_header: str,
    webhook_secret: str,
    tolerance_seconds: int = 300,
) -> bool:
    if not sig_header or not webhook_secret:
        return False
    parts: Dict[str, list[str]] = {}
    for item in sig_header.split(","):
        if "=" not in item:
            continue
        k, v = item.strip().split("=", 1)
        parts.setdefault(k, []).append(v)
    timestamps = parts.get("t", [])
    v1_sigs = parts.get("v1", [])
    if not timestamps or not v1_sigs:
        return False
    try:
        ts_int = int(timestamps[0])
    except ValueError:
        return False
    now_ts = int(datetime.now(timezone.utc).timestamp())
    if abs(now_ts - ts_int) > tolerance_seconds:
        return False

    signed_payload = f"{ts_int}.{raw_body.decode('utf-8')}".encode("utf-8")
    expected = hmac.new(webhook_secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, cand) for cand in v1_sigs)


def _provision_new_org_from_checkout(
    db: Session,
    txn: PaymentTransaction,
    edition: Edition,
) -> Tuple[Organisation, User, Optional[str]]:
    email_clean = (txn.buyer_email or "").strip().lower()
    org_name = (txn.organisation_name or f"{txn.buyer_name or 'Club'} Cricket Org").strip()
    existing_user = db.query(User).filter(User.email == email_clean).first() if email_clean else None

    base_slug = re.sub(r"[^a-z0-9]+", "-", org_name.lower()).strip("-") or "org"
    slug = base_slug
    idx = 1
    while db.query(Organisation).filter(Organisation.slug == slug).first():
        idx += 1
        slug = f"{base_slug}-{idx}"

    org = Organisation(
        name=org_name,
        slug=slug,
        org_type=txn.org_type or "local_organiser",
        contact_email=email_clean or None,
        status="active",
        default_interface_mode="simple",
        onboarding_completed=False,
    )
    db.add(org)
    db.flush()
    db.add(OrganisationSetting(organisation_id=org.id, interface_mode="simple"))

    role = db.query(Role).filter(Role.name == "org_admin").first() or db.query(Role).filter(Role.name == "super_admin").first()
    reset_tok: Optional[str] = None
    if existing_user:
        admin_user = existing_user
    else:
        base_uname = re.sub(r"[^a-z0-9_]+", "_", email_clean.split("@")[0]).strip("_") or "admin"
        uname = base_uname[:48]
        while db.query(User).filter(User.username == uname).first():
            uname = f"{base_uname[:40]}_{secrets.token_hex(2)}"
        admin_user = User(
            email=email_clean or f"{uname}@cricpulse.local",
            username=uname,
            full_name=(txn.buyer_name or "Organisation Admin").strip(),
            hashed_password=hash_password(secrets.token_urlsafe(24)),
            role_id=role.id,
            is_active=True,
            is_verified=True,
        )
        db.add(admin_user)
        db.flush()
        reset_tok = secrets.token_urlsafe(32)
        db.add(
            PasswordResetToken(
                user_id=admin_user.id,
                token=None,
                token_hash=hash_token(reset_tok),
                expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
            )
        )

    db.add(
        OrganisationMember(
            organisation_id=org.id,
            user_id=admin_user.id,
            role_id=role.id,
            is_default=True,
            is_active=True,
        )
    )
    return org, admin_user, reset_tok


def fulfill_paid_transaction(
    db: Session,
    txn: PaymentTransaction,
    provider_payment_id: str,
    provider_signature: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> Dict[str, Any]:
    """Idempotently settle a verified paid transaction and apply edition/add-on entitlements."""
    if txn.status == "paid":
        return {
            "already_fulfilled": True,
            "transaction_uid": txn.transaction_uid,
            "organisation_id": txn.organisation_id,
            "status": "paid",
        }

    existing_claim = (
        db.query(PaymentTransaction)
        .filter(
            PaymentTransaction.provider_payment_id == provider_payment_id,
            PaymentTransaction.id != txn.id,
        )
        .first()
    )
    if existing_claim:
        raise HTTPException(status_code=409, detail="Payment reference already applied to another transaction")

    now = datetime.now(timezone.utc)
    txn.status = "paid"
    txn.provider_payment_id = provider_payment_id
    if provider_signature:
        txn.provider_signature = provider_signature
    txn.paid_at = now

    created_org_admin_email: Optional[str] = None
    created_org_admin_name: Optional[str] = None
    created_org_admin_username: Optional[str] = None
    created_org_name: Optional[str] = None
    setup_reset_token: Optional[str] = None

    edition = db.query(Edition).filter(Edition.id == txn.edition_id).first() if txn.edition_id else None
    addon = db.query(Addon).filter(Addon.id == txn.addon_id).first() if txn.addon_id else None
    cart_items = list((txn.metadata_json or {}).get("cart_items") or [])

    if txn.organisation_id is None:
        if not edition:
            raise HTTPException(status_code=400, detail="Edition required for new-organisation provisioning")
        org, admin_user, setup_reset_token = _provision_new_org_from_checkout(db, txn, edition)
        txn.organisation_id = org.id
        txn.user_id = admin_user.id
        created_org_admin_email = admin_user.email
        created_org_admin_name = admin_user.full_name
        created_org_admin_username = admin_user.username
        created_org_name = org.name

        if txn.buyer_email:
            matching_inquiries = (
                db.query(SalesInquiry)
                .filter(SalesInquiry.email == txn.buyer_email.lower(), SalesInquiry.status == "new")
                .all()
            )
            for inq in matching_inquiries:
                inq.status = "provisioned"
                inq.handled_at = now

    def _apply_edition(ed_obj: Edition, cycle: str) -> None:
        dur_days = 365 if cycle == "annual" else 30
        latest_sub = (
            db.query(OrganisationSubscription)
            .filter(OrganisationSubscription.organisation_id == txn.organisation_id)
            .order_by(OrganisationSubscription.id.desc())
            .first()
        )
        base_start = now
        if latest_sub and latest_sub.status == "active" and latest_sub.edition_id == ed_obj.id:
            exp = latest_sub.expires_at.replace(tzinfo=timezone.utc) if latest_sub.expires_at.tzinfo is None else latest_sub.expires_at
            if exp > now:
                base_start = exp

        new_exp = base_start + timedelta(days=dur_days)
        if latest_sub and latest_sub.edition_id == ed_obj.id:
            latest_sub.status = "active"
            latest_sub.billing_cycle = cycle
            latest_sub.expires_at = new_exp
            latest_sub.grace_ends_at = None
        else:
            if latest_sub and latest_sub.status in {"active", "trialing", "grace"}:
                latest_sub.status = "cancelled"
            override_limits = dict(latest_sub.seller_override_limits_json or {}) if latest_sub else {}
            db.add(
                OrganisationSubscription(
                    organisation_id=txn.organisation_id,
                    edition_id=ed_obj.id,
                    billing_cycle=cycle,
                    status="active",
                    started_at=now,
                    expires_at=new_exp,
                    grandfathered_limits_json=dict(ed_obj.limits_json or {}),
                    seller_override_limits_json=override_limits,
                    notes=f"Online checkout {txn.transaction_uid} ({txn.provider})",
                )
            )

    def _apply_addon(ad_obj: Addon, cycle: str) -> None:
        dur_days = 365 if cycle == "annual" else 30
        existing_addon = (
            db.query(OrganisationAddon)
            .filter(
                OrganisationAddon.organisation_id == txn.organisation_id,
                OrganisationAddon.addon_id == ad_obj.id,
                OrganisationAddon.status == "active",
            )
            .first()
        )
        addon_exp = None if cycle == "one_time" else now + timedelta(days=dur_days)
        if existing_addon:
            if addon_exp:
                existing_addon.expires_at = addon_exp
        else:
            db.add(
                OrganisationAddon(
                    organisation_id=txn.organisation_id,
                    addon_id=ad_obj.id,
                    source="purchased",
                    status="active",
                    starts_at=now,
                    expires_at=addon_exp,
                    notes=f"Checkout {txn.transaction_uid} ({txn.provider})",
                )
            )

    settled_names: List[str] = []
    if cart_items:
        # Apply edition first so subscription state is fresh, then all add-ons
        for ci in cart_items:
            if ci.get("type") == "edition":
                ed_item = db.query(Edition).filter(Edition.code == ci.get("code")).first()
                if ed_item:
                    _apply_edition(ed_item, str(ci.get("billing_cycle") or txn.billing_cycle))
                    settled_names.append(ed_item.name)
        for ci in cart_items:
            if ci.get("type") == "addon":
                ad_item = db.query(Addon).filter(Addon.code == ci.get("code")).first()
                if ad_item:
                    _apply_addon(ad_item, str(ci.get("billing_cycle") or txn.billing_cycle))
                    settled_names.append(ad_item.name)
    elif txn.purchase_type in {"edition", "renewal"} and edition:
        _apply_edition(edition, txn.billing_cycle)
        settled_names.append(edition.name)
    elif txn.purchase_type == "addon" and addon:
        _apply_addon(addon, txn.billing_cycle)
        settled_names.append(addon.name)

    log_audit(
        db,
        action="billing.payment_succeeded",
        entity_type="payment_transaction",
        entity_id=txn.transaction_uid,
        user_id=txn.user_id,
        details={
            "provider": txn.provider,
            "purchase_type": txn.purchase_type,
            "amount_paise": int(txn.amount_paise),
            "provider_payment_id": provider_payment_id,
        },
        ip_address=ip_address,
        organisation_id=txn.organisation_id,
    )
    db.commit()
    db.refresh(txn)

    return {
        "already_fulfilled": False,
        "transaction_uid": txn.transaction_uid,
        "organisation_id": txn.organisation_id,
        "status": "paid",
        "amount_inr": float(Decimal(txn.amount_paise) / Decimal("100")),
        "item_name": " + ".join(settled_names) if settled_names else (edition.name if edition else (addon.name if addon else "Subscription")),
        "buyer_email": txn.buyer_email or created_org_admin_email,
        "buyer_name": txn.buyer_name or created_org_admin_name or "Customer",
        "created_org_name": created_org_name,
        "created_org_admin_username": created_org_admin_username,
        "setup_reset_token": setup_reset_token,
    }
