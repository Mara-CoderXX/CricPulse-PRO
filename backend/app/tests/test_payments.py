import hashlib
import hmac
import json
import time
from app.tests.helpers import login_as


def _razorpay_sig(order_id: str, payment_id: str, secret: str) -> str:
    return hmac.new(
        secret.encode("utf-8"),
        f"{order_id}|{payment_id}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def _stripe_sig(body_bytes: bytes, secret: str, ts: int | None = None) -> str:
    stamp = str(ts or int(time.time()))
    mac = hmac.new(secret.encode("utf-8"), f"{stamp}.{body_bytes.decode('utf-8')}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"t={stamp},v1={mac}"


def test_razorpay_and_stripe_checkout_verify_webhook_idempotency_and_seller_revenue(client, monkeypatch):
    from app.api.routes import payments as pay_routes
    from app.api.routes import seller as seller_routes
    from app.services import payments as pay_svc

    # 1. When unconfigured, checkout cleanly refuses with 503 (never fabricates payments)
    monkeypatch.setattr(pay_routes.settings, "RAZORPAY_KEY_ID", "")
    monkeypatch.setattr(pay_routes.settings, "RAZORPAY_KEY_SECRET", "")
    monkeypatch.setattr(pay_routes.settings, "STRIPE_SECRET_KEY", "")
    cfg_off = client.get("/api/payments/config")
    assert cfg_off.status_code == 200
    assert cfg_off.json()["any_gateway_enabled"] is False

    admin_headers = login_as(client, "superadmin")
    unconf = client.post(
        "/api/payments/checkout/create",
        headers=admin_headers,
        json={"purchase_type": "edition", "item_code": "league", "billing_cycle": "monthly", "provider": "razorpay"},
    )
    assert unconf.status_code == 503

    # 2. Configure test Razorpay & Stripe keys via monkeypatch
    monkeypatch.setattr(pay_routes.settings, "RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setattr(pay_routes.settings, "RAZORPAY_KEY_SECRET", "rzp_secret_abc")
    monkeypatch.setattr(pay_routes.settings, "RAZORPAY_WEBHOOK_SECRET", "rzp_wh_secret")
    monkeypatch.setattr(pay_routes.settings, "STRIPE_SECRET_KEY", "sk_test_123")
    monkeypatch.setattr(pay_routes.settings, "STRIPE_WEBHOOK_SECRET", "whsec_test_abc")
    monkeypatch.setattr(seller_routes.settings, "RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setattr(seller_routes.settings, "RAZORPAY_KEY_SECRET", "rzp_secret_abc")

    class FakeResp:
        def __init__(self, payload, status_code=200):
            self._payload = payload
            self.status_code = status_code
            self.text = json.dumps(payload)

        def json(self):
            return self._payload

    order_counter = {"n": 0}

    def fake_post(url, auth=None, headers=None, json=None, data=None, timeout=10.0):
        order_counter["n"] += 1
        if "api.razorpay.com/v1/orders" in url:
            return FakeResp({"id": f"order_rzp_{order_counter['n']}", "amount": json["amount"], "currency": "INR"})
        if "api.stripe.com/v1/checkout/sessions" in url:
            return FakeResp({"id": f"cs_test_{order_counter['n']}", "url": "https://checkout.stripe.com/pay/cs_test"})
        raise AssertionError(f"Unexpected POST URL: {url}")

    monkeypatch.setattr(pay_svc.httpx, "post", fake_post)

    # 3. Seller creates a fresh Starter org so we test real upgrade & addon dependency enforcement
    s_login = client.post("/api/seller/auth/login", json={"identifier": "seller", "password": "Seller@2026"})
    assert s_login.status_code == 200
    s_headers = {"Authorization": f"Bearer {s_login.json()['access_token']}"}
    cust_res = client.post(
        "/api/seller/customers",
        headers=s_headers,
        json={
            "name": "Malabar CC",
            "org_type": "village_club",
            "contact_email": "malabar@club.in",
            "admin_full_name": "Malabar Admin",
            "admin_username": "malabar_admin",
            "admin_password": "Password@2026",
            "edition_code": "starter",
            "billing_cycle": "trial",
            "duration_days": 7,
        },
    )
    assert cust_res.status_code == 201
    malabar_headers = login_as(client, "malabar_admin", "Password@2026")

    # Add-on missing prerequisite blocked cleanly (OBS Integration requires Broadcast Studio)
    obs_blocked = client.post(
        "/api/payments/checkout/create",
        headers=malabar_headers,
        json={"purchase_type": "addon", "item_code": "addon_obs_integration", "billing_cycle": "monthly", "provider": "razorpay"},
    )
    assert obs_blocked.status_code == 400
    assert obs_blocked.json()["detail"]["code"] == "MISSING_ADDON_DEPENDENCIES"

    # Starter org upgrades to League via Razorpay
    upg_order = client.post(
        "/api/payments/checkout/create",
        headers=malabar_headers,
        json={"purchase_type": "edition", "item_code": "league", "billing_cycle": "monthly", "provider": "razorpay"},
    )
    assert upg_order.status_code == 200, upg_order.text
    o_data = upg_order.json()
    assert o_data["amount_paise"] > 0

    # Bad signature rejected
    bad_verify = client.post(
        "/api/payments/checkout/verify",
        json={
            "transaction_uid": o_data["transaction_uid"],
            "provider": "razorpay",
            "razorpay_order_id": o_data["razorpay_order_id"],
            "razorpay_payment_id": "pay_rzp_001",
            "razorpay_signature": "forged-signature",
        },
    )
    assert bad_verify.status_code == 400

    # Valid signature succeeds and upgrades org to League
    valid_sig = _razorpay_sig(o_data["razorpay_order_id"], "pay_rzp_001", "rzp_secret_abc")
    ok_verify = client.post(
        "/api/payments/checkout/verify",
        json={
            "transaction_uid": o_data["transaction_uid"],
            "provider": "razorpay",
            "razorpay_order_id": o_data["razorpay_order_id"],
            "razorpay_payment_id": "pay_rzp_001",
            "razorpay_signature": valid_sig,
        },
    )
    assert ok_verify.status_code == 200
    assert ok_verify.json()["status"] == "paid"

    ent_after = client.get("/api/subscriptions/entitlements", headers=malabar_headers)
    assert ent_after.status_code == 200
    assert ent_after.json()["edition"]["code"] == "league"

    # Webhook replay with invalid signature returns 401; valid signature is idempotent
    wh_body = json.dumps(
        {
            "event": "payment.captured",
            "payload": {"payment": {"entity": {"id": "pay_rzp_001", "order_id": o_data["razorpay_order_id"]}}},
        }
    ).encode("utf-8")
    assert client.post("/api/payments/webhook/razorpay", content=wh_body, headers={"X-Razorpay-Signature": "bad"}).status_code == 401
    wh_ok = client.post(
        "/api/payments/webhook/razorpay",
        content=wh_body,
        headers={"X-Razorpay-Signature": hmac.new(b"rzp_wh_secret", wh_body, hashlib.sha256).hexdigest()},
    )
    assert wh_ok.status_code == 200
    assert wh_ok.json()["fulfilled"] is False  # Already settled idempotently!

    # 4. Public /buyers self-serve checkout via Stripe + webhook provisions brand-new organisation
    pub_order = client.post(
        "/api/payments/public/checkout/create",
        json={
            "buyer_name": "Vikram Sethi",
            "buyer_email": "vikram@coastalcup.in",
            "organisation_name": "Coastal Premier League",
            "org_type": "commercial_league",
            "edition_code": "bidding_broadcast",
            "billing_cycle": "monthly",
            "provider": "stripe",
        },
    )
    assert pub_order.status_code == 200, pub_order.text
    s_data = pub_order.json()
    assert s_data["checkout_url"].startswith("https://checkout.stripe.com/")

    stripe_ev = json.dumps(
        {
            "type": "checkout.session.completed",
            "data": {"object": {"id": s_data["stripe_session_id"], "payment_status": "paid", "payment_intent": "pi_stripe_999"}},
        }
    ).encode("utf-8")
    # Bad/stale Stripe signature fails
    assert client.post(
        "/api/payments/webhook/stripe",
        content=stripe_ev,
        headers={"Stripe-Signature": _stripe_sig(stripe_ev, "whsec_test_abc", ts=int(time.time()) - 900)},
    ).status_code == 401

    stripe_wh = client.post(
        "/api/payments/webhook/stripe",
        content=stripe_ev,
        headers={"Stripe-Signature": _stripe_sig(stripe_ev, "whsec_test_abc")},
    )
    assert stripe_wh.status_code == 200
    assert stripe_wh.json()["fulfilled"] is True

    # 5. History is tenant-isolated; Seller Overview & Payments report exact verified revenue
    malabar_hist = client.get("/api/payments/history", headers=malabar_headers)
    assert malabar_hist.status_code == 200
    assert len(malabar_hist.json()) == 1
    assert malabar_hist.json()[0]["transaction_uid"] == o_data["transaction_uid"]

    ov = client.get("/api/seller/overview", headers=s_headers)
    assert ov.status_code == 200
    assert ov.json()["payment_provider_integrated"] is True
    assert ov.json()["paid_transactions_count"] == 2
    assert ov.json()["total_revenue_inr"] == o_data["amount_inr"] + s_data["amount_inr"]

    s_pays = client.get("/api/seller/payments", headers=s_headers)
    assert s_pays.status_code == 200
    assert len(s_pays.json()["items"]) == 2


def test_smart_cart_overlap_dependencies_and_multi_item_checkout(client, monkeypatch):
    from app.api.routes import payments as pay_routes
    from app.services import payments as pay_svc

    monkeypatch.setattr(pay_routes.settings, "RAZORPAY_KEY_ID", "rzp_test_cart")
    monkeypatch.setattr(pay_routes.settings, "RAZORPAY_KEY_SECRET", "rzp_cart_secret")

    class FakeResp:
        def __init__(self, payload, status_code=200):
            self._payload = payload
            self.status_code = status_code
            self.text = json.dumps(payload)

        def json(self):
            return self._payload

    order_seq = {"n": 100}

    def fake_post(url, auth=None, headers=None, json=None, data=None, timeout=10.0):
        order_seq["n"] += 1
        return FakeResp({"id": f"order_cart_{order_seq['n']}", "amount": json["amount"], "currency": "INR"})

    monkeypatch.setattr(pay_svc.httpx, "post", fake_post)

    # 1. Public cart rejects 100% redundant add-on (bidding_broadcast already includes broadcast_studio)
    red_res = client.post(
        "/api/payments/public/cart/preview",
        json={
            "edition_code": "bidding_broadcast",
            "addon_codes": ["addon_broadcast_studio"],
            "billing_cycle": "monthly",
        },
    )
    assert red_res.status_code == 400
    assert red_res.json()["detail"]["code"] == "REDUNDANT_OVERLAP"

    # 2. Public cart rejects missing prerequisite (bidding_only + OBS without Broadcast Studio)
    dep_res = client.post(
        "/api/payments/public/cart/preview",
        json={
            "edition_code": "bidding_only",
            "addon_codes": ["addon_obs_integration"],
            "billing_cycle": "monthly",
        },
    )
    assert dep_res.status_code == 400
    assert dep_res.json()["detail"]["code"] == "MISSING_CART_DEPENDENCIES"

    # 3. Public cart warns on partial overlap (match_only includes advanced_reports; financial suite adds sponsor_manager & financial_suite)
    warn_res = client.post(
        "/api/payments/public/cart/preview",
        json={
            "edition_code": "match_only",
            "addon_codes": ["addon_financial_suite"],
            "billing_cycle": "monthly",
        },
    )
    assert warn_res.status_code == 200, warn_res.text
    warn_data = warn_res.json()
    assert len(warn_data["items"]) == 2
    assert len(warn_data["warnings"]) == 1
    assert "Overlap notice" in warn_data["warnings"][0]

    # 4. Multi-item public checkout: Bidding Only + Broadcast Studio + OBS Integration (valid stacked dependencies!)
    cart_order = client.post(
        "/api/payments/public/cart/checkout/create",
        json={
            "buyer_name": "Kiran Patel",
            "buyer_email": "kiran@cartclub.in",
            "organisation_name": "Cart Bundle Club",
            "org_type": "local_organiser",
            "edition_code": "bidding_only",
            "addon_codes": ["addon_broadcast_studio", "addon_obs_integration"],
            "billing_cycle": "monthly",
            "provider": "razorpay",
        },
    )
    assert cart_order.status_code == 200, cart_order.text
    cdata = cart_order.json()
    assert len(cdata["items"]) == 3

    sig = _razorpay_sig(cdata["razorpay_order_id"], "pay_cart_777", "rzp_cart_secret")
    verify_res = client.post(
        "/api/payments/checkout/verify",
        json={
            "transaction_uid": cdata["transaction_uid"],
            "provider": "razorpay",
            "razorpay_order_id": cdata["razorpay_order_id"],
            "razorpay_payment_id": "pay_cart_777",
            "razorpay_signature": sig,
        },
    )
    assert verify_res.status_code == 200, verify_res.text
    vdata = verify_res.json()
    assert vdata["status"] == "paid"
    assert vdata["organisation_id"] is not None

    # Verify the newly provisioned org has bidding_only + BOTH add-on features active
    from app.core.database import SessionLocal
    from app.services.entitlements import evaluate_organisation_entitlements

    with SessionLocal() as db:
        ent = evaluate_organisation_entitlements(db, vdata["organisation_id"])
        assert ent["edition"]["code"] == "bidding_only"
        assert {a["code"] for a in ent["active_addons"]} == {"addon_broadcast_studio", "addon_obs_integration"}
        assert "broadcast_studio" in ent["enabled_features"]
        assert "obs_integration" in ent["enabled_features"]
        assert "auction_engine" in ent["enabled_features"]
