import os
from pathlib import Path
import tempfile
import pytest
from fastapi.testclient import TestClient

_tmp = tempfile.mkdtemp(prefix="seller_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp) / 'seller_test.db'}"

from app.config import get_seller_settings  # noqa: E402
get_seller_settings.cache_clear()

from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def seller_client():
    with TestClient(app) as c:
        yield c


def test_seller_storefront_checkout_bundle_and_vendor_admin(seller_client):
    # 1. Public commercial plans (no trial)
    plans = seller_client.get("/api/plans")
    assert plans.status_code == 200
    assert len(plans.json()) == 3
    assert all(p["price_inr"] >= 14999 for p in plans.json())

    # 2. Vendor dashboard rejects unauthenticated requests
    unauth = seller_client.get("/api/vendor/dashboard")
    assert unauth.status_code == 401

    # 3. Buyer purchases District & City Pro via checkout
    order = seller_client.post(
        "/api/checkout/create-order",
        json={
            "plan_code": "district_pro",
            "buyer_name": "Arjun Mehta",
            "buyer_email": "arjun@punecricket.org",
            "organization_name": "Pune Cricket Association",
        },
    )
    assert order.status_code == 200

    verified = seller_client.post(
        "/api/checkout/verify",
        json={
            "plan_code": "district_pro",
            "buyer_name": "Arjun Mehta",
            "buyer_email": "arjun@punecricket.org",
            "organization_name": "Pune Cricket Association",
            "razorpay_order_id": order.json()["order_id"],
            "razorpay_payment_id": "pay_test_999",
            "razorpay_signature": "sandbox",
        },
    )
    assert verified.status_code == 201
    key = verified.json()["license_key"]
    assert key.startswith("CRIC-DIST-")

    # 4. Customer server remote license verification succeeds
    remote = seller_client.post(
        "/api/license/verify",
        json={"license_key": key, "server_url": "https://pune.cricpulse.org"},
    )
    assert remote.status_code == 200
    assert remote.json()["is_valid"] is True

    # 5. Deploy kit zip downloads
    kit = seller_client.get(f"/api/bundle/{key}")
    assert kit.status_code == 200
    assert kit.headers["content-type"] == "application/zip"

    # 6. Vendor owner logs in, configures Razorpay keys, and revokes license
    v_login = seller_client.post("/api/vendor/login", json={"identifier": "vendor", "password": "Vendor@2026"})
    assert v_login.status_code == 200
    vh = {"Authorization": f"Bearer {v_login.json()['access_token']}"}

    dash = seller_client.get("/api/vendor/dashboard", headers=vh)
    assert dash.status_code == 200
    assert dash.json()["total_revenue_inr"] >= 34999

    save_int = seller_client.post(
        "/api/vendor/integrations",
        headers=vh,
        json={"razorpay_key_id": "rzp_test_vendor123", "razorpay_key_secret": "sec_123"},
    )
    assert save_int.status_code == 200
    assert seller_client.get("/api/payment-config").json()["razorpay_configured"] is True

    # Toggle/revoke license and verify remote check blocks it
    lic_id = verified.json()["id"]
    seller_client.patch(f"/api/vendor/licenses/{lic_id}/toggle", headers=vh)
    revoked_check = seller_client.post("/api/license/verify", json={"license_key": key})
    assert revoked_check.status_code == 403
