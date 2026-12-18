from app.tests.helpers import login_as


def test_customer_subscription_status_activation_and_gate(client):
    super_headers = login_as(client, "superadmin")

    # 1. Seeded demo license is active and remembers superadmin
    st = client.get("/api/subscriptions/status", headers=super_headers)
    assert st.status_code == 200
    assert st.json()["has_active_subscription"] is True
    assert st.json()["license"]["license_key"] == "CRIC-DIST-DEMO-2026"

    # 2. Remember token lookup works across browser restarts
    rem = st.json()["license"]["remember_token"]
    st_rem = client.get("/api/subscriptions/status", headers={"X-Remember-Token": rem})
    assert st_rem.status_code == 200
    assert st_rem.json()["remembered_user"]["username"] == "superadmin"

    # 3. Seller routes are strictly isolated from unauthenticated and customer callers
    client.cookies.clear()
    assert client.get("/api/seller/overview").status_code == 401
    assert client.get("/api/seller/overview", headers=super_headers).status_code in (401, 403)
    assert client.get("/api/seller/customers", headers=super_headers).status_code in (401, 403)


def test_broadcast_studio_capabilities_and_customer_resend_config(client):
    super_headers = login_as(client, "superadmin")

    cap = client.get("/api/broadcast/capabilities")
    assert cap.status_code == 200
    preset_ids = {p["id"] for p in cap.json()["presets"]}
    assert {"youtube", "instagram", "facebook", "custom"}.issubset(preset_ids)

    # Customer Super Admin can configure Resend email for league notifications (no vendor Razorpay keys)
    save_email = client.post(
        "/api/system/integrations",
        headers=super_headers,
        json={"email_from": "MPL League <league@mpl.org>"},
    )
    assert save_email.status_code == 200
    assert save_email.json()["email_from"] == "MPL League <league@mpl.org>"
    assert "razorpay_configured" not in save_email.json()
