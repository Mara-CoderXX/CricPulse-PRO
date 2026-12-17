from app.tests.helpers import login_as


def test_commercial_plans_no_trial_seller_bundle_and_subscription_gate(client):
    super_headers = login_as(client, "superadmin")

    # 1. Verify plans list has NO free trial and realistic commercial pricing
    plans_res = client.get("/api/subscriptions/plans")
    assert plans_res.status_code == 200
    plans = plans_res.json()
    assert len(plans) == 3
    assert all(p["code"] != "trial" and p["price_inr"] >= 14999 for p in plans)

    # 2. Revoke seeded active license so server has no active subscription
    ledger = client.get("/api/seller/licenses", headers=super_headers).json()
    for lic in ledger["licenses"]:
        if lic["status"] == "active":
            client.patch(f"/api/seller/licenses/{lic['id']}/toggle", headers=super_headers)

    status_off = client.get("/api/subscriptions/status")
    assert status_off.status_code == 200
    assert status_off.json()["has_active_subscription"] is False

    # Creating tournament is blocked (402 Payment Required) without active subscription
    blocked = client.post(
        "/api/tournaments",
        headers=super_headers,
        json={"name": "Blocked Cup", "short_name": "BC", "city": "Mumbai"},
    )
    assert blocked.status_code == 402

    # 3. Purchase Premier Franchise Enterprise (₹79,999) via Seller API
    purchase = client.post(
        "/api/seller/purchase",
        headers=super_headers,
        json={
            "plan_code": "mega_enterprise",
            "buyer_name": "Vikramaditya Rao",
            "buyer_email": "superadmin@cricpulse.local",
            "organization_name": "Maharashtra Premier Association",
        },
    )
    assert purchase.status_code == 201, purchase.text
    lic_data = purchase.json()
    assert lic_data["license_key"].startswith("CRIC-MEGA-")
    assert lic_data["amount_paid_inr"] == 79999.0
    remember_token = lic_data["remember_token"]
    assert remember_token

    # 4. Download cross-platform software bundle (.zip)
    bundle = client.get(f"/api/seller/bundle/{lic_data['license_key']}")
    assert bundle.status_code == 200
    assert bundle.headers["content-type"] == "application/zip"
    assert len(bundle.content) > 200

    # 5. Server remembers subscribed Super Admin via remember token
    status_on = client.get(
        "/api/subscriptions/status",
        headers={"X-Remember-Token": remember_token},
    )
    assert status_on.status_code == 200
    assert status_on.json()["has_active_subscription"] is True
    assert status_on.json()["remembered_user"]["username"] == "superadmin"

    # 6. Creating tournament now succeeds
    allowed = client.post(
        "/api/tournaments",
        headers=super_headers,
        json={"name": "Subscribed Cup 2026", "short_name": "SC26", "city": "Nagpur"},
    )
    assert allowed.status_code == 201


def test_broadcast_studio_capabilities_and_presets(client):
    cap = client.get("/api/broadcast/capabilities")
    assert cap.status_code == 200
    data = cap.json()
    preset_ids = {p["id"] for p in data["presets"]}
    assert {"youtube", "instagram", "facebook", "custom"}.issubset(preset_ids)
    assert len(data["camera_recommendations"]) >= 3
