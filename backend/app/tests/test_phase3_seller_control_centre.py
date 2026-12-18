import app.core.database as db_mod
from app.core.mfa import generate_totp_code
from app.models.tournament import Tournament
from app.tests.helpers import login_as


def _seller_login(client, identifier: str = "seller", password: str = "Seller@2026") -> str:
    res = client.post("/api/seller/auth/login", json={"identifier": identifier, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_customer_cannot_access_seller_portal(client):
    client.cookies.clear()
    assert client.get("/api/seller/overview").status_code == 401
    assert client.get("/api/seller/customers").status_code == 401
    assert client.get("/api/seller/editions").status_code == 401

    cust_headers = login_as(client, "superadmin")

    # Customer JWT has aud="customer" and role != "seller_admin" -> strictly rejected
    for endpoint in (
        "/api/seller/overview",
        "/api/seller/customers",
        "/api/seller/editions",
        "/api/seller/features",
        "/api/seller/addons",
        "/api/seller/global-config",
        "/api/seller/audit-logs",
    ):
        resp = client.get(endpoint, headers=cust_headers)
        assert resp.status_code in (401, 403), f"{endpoint} returned {resp.status_code}"


def test_seller_auth_mfa_and_recovery_code(client):
    client.cookies.clear()
    token = _seller_login(client)
    headers = {"Authorization": f"Bearer {token}"}

    me = client.get("/api/seller/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["username"] == "seller"

    # Setup & confirm TOTP MFA
    setup = client.post("/api/seller/auth/mfa/setup", headers=headers)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert "otpauth://totp/" in setup.json()["otpauth_uri"]
    assert setup.json()["qr_data_uri"].startswith("data:image/png;base64,")

    totp_now = generate_totp_code(secret)
    confirm = client.post(
        "/api/seller/auth/mfa/confirm",
        json={"secret": secret, "code": totp_now, "password": "Seller@2026"},
        headers=headers,
    )
    assert confirm.status_code == 200, confirm.text
    recovery_codes = confirm.json()["recovery_codes"]
    assert len(recovery_codes) == 8

    # Subsequent login requires MFA challenge
    login_res = client.post("/api/seller/auth/login", json={"identifier": "seller", "password": "Seller@2026"})
    assert login_res.status_code == 200
    assert login_res.json()["mfa_required"] is True
    challenge = login_res.json()["challenge_token"]

    # Bad code rejected
    bad_mfa = client.post("/api/seller/auth/mfa/verify", json={"challenge_token": challenge, "code": "000000"})
    assert bad_mfa.status_code == 401

    # Valid TOTP works
    good_mfa = client.post(
        "/api/seller/auth/mfa/verify",
        json={"challenge_token": challenge, "code": generate_totp_code(secret)},
    )
    assert good_mfa.status_code == 200
    mfa_headers = {"Authorization": f"Bearer {good_mfa.json()['access_token']}"}
    assert client.get("/api/seller/overview", headers=mfa_headers).status_code == 200

    # Recovery code works once, then cannot be reused
    login_res2 = client.post("/api/seller/auth/login", json={"identifier": "seller", "password": "Seller@2026"})
    challenge2 = login_res2.json()["challenge_token"]
    rec_verify = client.post(
        "/api/seller/auth/mfa/verify",
        json={"challenge_token": challenge2, "code": recovery_codes[0]},
    )
    assert rec_verify.status_code == 200

    login_res3 = client.post("/api/seller/auth/login", json={"identifier": "seller", "password": "Seller@2026"})
    challenge3 = login_res3.json()["challenge_token"]
    rec_reuse = client.post(
        "/api/seller/auth/mfa/verify",
        json={"challenge_token": challenge3, "code": recovery_codes[0]},
    )
    assert rec_reuse.status_code == 401

    # Factory reset requires password + valid TOTP + exact confirmation phrase
    bad_factory = client.post(
        "/api/seller/factory/reset-defaults",
        json={"password": "Seller@2026", "totp_code": "000000", "confirm_phrase": "RESET_PLATFORM_DEFAULTS"},
        headers=mfa_headers,
    )
    assert bad_factory.status_code == 403

    ok_factory = client.post(
        "/api/seller/factory/reset-defaults",
        json={
            "password": "Seller@2026",
            "totp_code": generate_totp_code(secret),
            "confirm_phrase": "RESET_PLATFORM_DEFAULTS",
        },
        headers=mfa_headers,
    )
    assert ok_factory.status_code == 200
    assert ok_factory.json()["configs"]["default_edition_code"]["value"] == "starter"

    # Regenerate recovery codes requires password + valid TOTP
    regen_bad = client.post(
        "/api/seller/auth/mfa/recovery-codes/regenerate",
        json={"password": "Seller@2026", "code": "000000"},
        headers=mfa_headers,
    )
    assert regen_bad.status_code == 401
    regen_ok = client.post(
        "/api/seller/auth/mfa/recovery-codes/regenerate",
        json={"password": "Seller@2026", "code": generate_totp_code(secret)},
        headers=mfa_headers,
    )
    assert regen_ok.status_code == 200
    assert len(regen_ok.json()["recovery_codes"]) == 8

    # Disable MFA requires valid password + TOTP/recovery code
    dis_bad_pw = client.post(
        "/api/seller/auth/mfa/disable",
        json={"password": "WrongPassword", "code": generate_totp_code(secret)},
        headers=mfa_headers,
    )
    assert dis_bad_pw.status_code == 403

    dis_bad_code = client.post(
        "/api/seller/auth/mfa/disable",
        json={"password": "Seller@2026", "code": "000000"},
        headers=mfa_headers,
    )
    assert dis_bad_code.status_code == 401

    dis_ok = client.post(
        "/api/seller/auth/mfa/disable",
        json={"password": "Seller@2026", "code": generate_totp_code(secret)},
        headers=mfa_headers,
    )
    assert dis_ok.status_code == 200
    assert dis_ok.json()["mfa_enabled"] is False

    # Subsequent login no longer prompts MFA challenge
    login_after_disable = client.post("/api/seller/auth/login", json={"identifier": "seller", "password": "Seller@2026"})
    assert login_after_disable.status_code == 200
    assert login_after_disable.json()["mfa_required"] is False


def test_seller_commercial_catalogue_and_customer_lifecycle(client):
    client.cookies.clear()
    # Login via seller created directly in DB without MFA so test is deterministic regardless of order
    # If previous test enabled MFA on 'seller', verify or create second seller directly
    db = db_mod.SessionLocal()
    try:
        from app.models.seller import SellerAdmin
        from app.core.security import hash_password

        if not db.query(SellerAdmin).filter(SellerAdmin.username == "seller_ops").first():
            db.add(
                SellerAdmin(
                    email="seller_ops@cricpulse.local",
                    username="seller_ops",
                    full_name="Seller Operations",
                    hashed_password=hash_password("SellerOps@2026"),
                    is_active=True,
                    mfa_enabled=False,
                )
            )
            db.commit()
    finally:
        db.close()

    token = _seller_login(client, "seller_ops", "SellerOps@2026")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Create customer on Starter edition
    cust_res = client.post(
        "/api/seller/customers",
        json={
            "name": "Greenfield Village Club",
            "org_type": "village_club",
            "contact_email": "greenfield@club.local",
            "admin_full_name": "Ramesh Patel",
            "admin_username": "ramesh_club",
            "admin_password": "Password@2026",
            "edition_code": "starter",
            "billing_cycle": "trial",
            "duration_days": 14,
        },
        headers=headers,
    )
    assert cust_res.status_code == 201, cust_res.text
    org_id = cust_res.json()["id"]

    # 2. Overview reflects active customer & trial count without fabricating revenue
    ov = client.get("/api/seller/overview", headers=headers)
    assert ov.status_code == 200
    ov_data = ov.json()
    assert ov_data["total_customers"] >= 2
    assert "edition_distribution" in ov_data

    # 3. Grant OBS add-on without Broadcast Studio fails dependency validation
    bad_addon = client.post(
        f"/api/seller/customers/{org_id}/addons",
        json={"addon_code": "addon_obs_integration", "source": "purchased"},
        headers=headers,
    )
    assert bad_addon.status_code == 400
    assert "prerequisite" in bad_addon.json()["detail"].lower()

    # Grant Broadcast Studio add-on first, then OBS succeeds
    ok_bc = client.post(
        f"/api/seller/customers/{org_id}/addons",
        json={"addon_code": "addon_broadcast_studio", "source": "purchased"},
        headers=headers,
    )
    assert ok_bc.status_code == 201
    assert "broadcast_studio" in ok_bc.json()["enabled_features"]

    ok_obs = client.post(
        f"/api/seller/customers/{org_id}/addons",
        json={"addon_code": "addon_obs_integration", "source": "promotional", "duration_days": 30},
        headers=headers,
    )
    assert ok_obs.status_code == 201
    assert "obs_integration" in ok_obs.json()["enabled_features"]

    # 4. Feature global deactivation requires impact confirmation
    feats = client.get("/api/seller/features", headers=headers).json()
    obs_feat = next(f for f in feats if f["key"] == "obs_integration")
    no_confirm = client.patch(
        f"/api/seller/features/{obs_feat['id']}",
        json={
            "key": obs_feat["key"],
            "name": obs_feat["name"],
            "description": obs_feat["description"],
            "category": obs_feat["category"],
            "dependencies_json": obs_feat["dependencies_json"],
            "config_schema_json": obs_feat["config_schema_json"],
            "is_active": False,
            "is_addon_eligible": True,
            "is_retired": False,
            "confirm_impact": False,
        },
        headers=headers,
    )
    assert no_confirm.status_code == 409
    assert no_confirm.json()["detail"]["code"] == "IMPACT_CONFIRMATION_REQUIRED"

    # 5. Custom entitlement + edition creation + global config secret guard
    ce = client.post(
        f"/api/seller/customers/{org_id}/custom-entitlements",
        json={"feature_key": "player_analytics", "enabled": True, "reason": "Pilot tournament agreement"},
        headers=headers,
    )
    assert ce.status_code == 201
    assert "player_analytics" in ce.json()["enabled_features"]

    new_ed = client.post(
        "/api/seller/editions",
        json={
            "code": "academy_custom",
            "name": "Academy Special",
            "description": "Tailored academy package",
            "customer_description": "Academy starter bundle",
            "monthly_price_inr": 999,
            "annual_price_inr": 9990,
            "trial_days": 14,
            "limits_json": {"max_active_tournaments": 2, "max_teams_per_tournament": 10},
            "feature_keys": ["core_tournament", "team_management", "player_management"],
        },
        headers=headers,
    )
    assert new_ed.status_code == 201, new_ed.text

    bad_cfg = client.put(
        "/api/seller/global-config",
        json={"configs": {"jwt_secret": "should-be-blocked"}},
        headers=headers,
    )
    assert bad_cfg.status_code == 400

    # 5b. Pre-confirm subscription impact preview & independent usage limits endpoint
    prev_sub = client.post(
        f"/api/seller/customers/{org_id}/subscription/preview",
        json={"edition_code": "league", "billing_cycle": "monthly", "status": "active", "duration_days": 30},
        headers=headers,
    )
    assert prev_sub.status_code == 200
    assert prev_sub.json()["after_edition"] == "CricPulse League"
    assert "advanced_auction" in prev_sub.json()["gained_features"]

    lim_upd = client.patch(
        f"/api/seller/customers/{org_id}/limits",
        json={"overrides": {"max_players_per_tournament": 350, "max_users": 25}},
        headers=headers,
    )
    assert lim_upd.status_code == 200
    assert lim_upd.json()["limits"]["max_players_per_tournament"] == 350
    assert lim_upd.json()["limits"]["max_users"] == 25

    # 6. Suspending customer blocks access without deleting their data
    # First create a tournament as that customer's admin
    cust_login = client.post("/api/auth/login", json={"identifier": "ramesh_club", "password": "Password@2026"})
    assert cust_login.status_code == 200
    t_create = client.post(
        "/api/tournaments",
        json={"name": "Greenfield Cup", "short_name": "GFC", "season": "2026", "city": "Pune"},
        headers={"Authorization": f"Bearer {cust_login.json()['access_token']}"},
    )
    assert t_create.status_code in (200, 201), t_create.text

    susp = client.patch(
        f"/api/seller/customers/{org_id}/status",
        json={"status": "suspended", "reason": "Non-payment"},
        headers=headers,
    )
    assert susp.status_code == 200
    assert susp.json()["status"] == "suspended"

    db = db_mod.SessionLocal()
    try:
        assert db.query(Tournament).filter(Tournament.organisation_id == org_id).count() == 1
    finally:
        db.close()

    # Reactivate preserves tournament
    react = client.patch(
        f"/api/seller/customers/{org_id}/status",
        json={"status": "active", "reason": "Payment received"},
        headers=headers,
    )
    assert react.status_code == 200

    # Audit logs recorded seller actions
    logs = client.get("/api/seller/audit-logs", headers=headers)
    assert logs.status_code == 200
    actions = [entry["action"] for entry in logs.json()]
    assert "seller.customer_created" in actions
    assert "seller.customer_suspended" in actions
    assert "seller.edition_created" in actions
