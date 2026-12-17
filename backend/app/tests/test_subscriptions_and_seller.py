from app.tests.helpers import login_as


def test_seller_purchase_remember_user_and_subscription_gate(client):
    super_headers = login_as(client, "superadmin")

    # 1. Plans list returns seeded tiers
    plans = client.get("/api/subscriptions/plans")
    assert plans.status_code == 200
    assert len(plans.json()) >= 3

    # 2. Revoke seeded active license so server has no active subscription
    ledger = client.get("/api/seller/licenses", headers=super_headers).json()
    for lic in ledger["licenses"]:
        if lic["status"] == "active":
            client.patch(f"/api/seller/licenses/{lic['id']}/toggle", headers=super_headers)

    # Confirm subscription status is now inactive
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

    # 3. Purchase a Mega League plan via Seller API
    purchase = client.post(
        "/api/seller/purchase",
        headers=super_headers,
        json={
            "plan_code": "mega_league",
            "buyer_name": "Vikramaditya Rao",
            "buyer_email": "superadmin@cricpulse.local",
            "organization_name": "Maharashtra Premier Association",
        },
    )
    assert purchase.status_code == 201, purchase.text
    lic_data = purchase.json()
    assert lic_data["license_key"].startswith("CRIC-MEGA-")
    remember_token = lic_data["remember_token"]
    assert remember_token

    # 4. Server remembers the subscribed Super Admin via remember token even without Authorization header
    status_on = client.get(
        "/api/subscriptions/status",
        headers={"X-Remember-Token": remember_token},
    )
    assert status_on.status_code == 200
    assert status_on.json()["has_active_subscription"] is True
    assert status_on.json()["remembered_user"]["username"] == "superadmin"

    # 5. Creating tournament now succeeds
    allowed = client.post(
        "/api/tournaments",
        headers=super_headers,
        json={"name": "Subscribed Cup 2026", "short_name": "SC26", "city": "Nagpur"},
    )
    assert allowed.status_code == 201
