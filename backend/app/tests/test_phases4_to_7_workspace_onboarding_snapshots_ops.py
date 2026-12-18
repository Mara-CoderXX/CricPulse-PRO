import app.core.database as db_mod
from app.core.security import hash_password
from app.models.seller import SellerAdmin
from app.models.snapshot import ConfigurationSnapshot
from app.models.tournament import Tournament
from app.tests.helpers import login_as


def _ensure_seller_and_login(client) -> str:
    db = db_mod.SessionLocal()
    try:
        if not db.query(SellerAdmin).filter(SellerAdmin.username == "seller_p47").first():
            db.add(
                SellerAdmin(
                    email="seller_p47@cricpulse.local",
                    username="seller_p47",
                    full_name="Phase 4-7 Seller",
                    hashed_password=hash_password("SellerP47@2026"),
                    is_active=True,
                    mfa_enabled=False,
                )
            )
            db.commit()
    finally:
        db.close()

    res = client.post("/api/seller/auth/login", json={"identifier": "seller_p47", "password": "SellerP47@2026"})
    assert res.status_code == 200
    return res.json()["access_token"]


def test_modes_settings_factory_and_onboarding_flow(client):
    client.cookies.clear()
    seller_tok = _ensure_seller_and_login(client)
    seller_headers = {"Authorization": f"Bearer {seller_tok}"}

    # Seller creates a new Starter customer with onboarding_completed=False
    create_cust = client.post(
        "/api/seller/customers",
        json={
            "name": "Riverdale Village Club",
            "org_type": "village_club",
            "contact_email": "riverdale@club.local",
            "admin_full_name": "Kiran Rao",
            "admin_username": "kiran_riverdale",
            "admin_password": "Password@2026",
            "edition_code": "starter",
            "billing_cycle": "trial",
            "duration_days": 14,
        },
        headers=seller_headers,
    )
    assert create_cust.status_code == 201
    org_id = create_cust.json()["id"]

    # Customer logs in -> sees onboarding_completed == False
    login_res = client.post("/api/auth/login", json={"identifier": "kiran_riverdale", "password": "Password@2026"})
    assert login_res.status_code == 200
    assert login_res.json()["user"]["onboarding_completed"] is False
    cust_tok = login_res.json()["access_token"]
    cust_headers = {"Authorization": f"Bearer {cust_tok}"}

    # Switching to Professional Mode NEVER grants Broadcast Studio entitlement on Starter!
    mode_res = client.put(
        "/api/settings/interface-mode",
        json={"interface_mode": "professional", "set_as_org_default": True},
        headers=cust_headers,
    )
    assert mode_res.status_code == 200
    assert mode_res.json()["effective_interface_mode"] == "professional"

    adv_blocked = client.put(
        "/api/settings/advanced",
        json={"broadcast_settings": {"resolution": "1080p"}},
        headers=cust_headers,
    )
    assert adv_blocked.status_code == 403

    # Secret injection into settings is rejected
    secret_blocked = client.put(
        "/api/settings/advanced",
        json={"auction_rules": {"jwt_secret": "bad-idea"}},
        headers=cust_headers,
    )
    assert secret_blocked.status_code == 400

    # Onboarding Wizard autosave + plan warning + resume + complete
    ob_get = client.get("/api/onboarding", headers=cust_headers)
    assert ob_get.status_code == 200
    assert ob_get.json()["progress"]["current_step"] == 1

    step3 = client.put(
        "/api/onboarding/step",
        json={
            "current_step": 4,
            "step_data": {
                "org_name": "Riverdale Village XI",
                "tournament_name": "Riverdale Summer Trophy",
                "expected_teams": 30,  # exceeds Starter cap -> advisory warning
                "expected_players": 400,
            },
        },
        headers=cust_headers,
    )
    assert step3.status_code == 200
    assert len(step3.json()["warnings"]) >= 1

    complete = client.post(
        "/api/onboarding/complete",
        json={
            "org_name": "Riverdale Village XI",
            "org_type": "village_club",
            "location": "Nashik",
            "interface_mode": "simple",
            "create_tournament": True,
            "tournament_name": "Riverdale Summer Trophy",
            "tournament_city": "Nashik",
            "invites": [{"full_name": "Scorer One", "email": "scorer.rv@club.local", "role_name": "scorer"}],
        },
        headers=cust_headers,
    )
    assert complete.status_code == 200, complete.text
    assert complete.json()["onboarding_completed"] is True
    assert complete.json()["tournament"]["name"] == "Riverdale Summer Trophy"
    assert len(complete.json()["invited_members"]) == 1

    # Customer Factory Settings requires password unlock (never hardcoded secret)
    bad_unlock = client.post(
        "/api/settings/factory/unlock",
        json={"password": "wrong-password"},
        headers=cust_headers,
    )
    assert bad_unlock.status_code == 403

    ok_unlock = client.post(
        "/api/settings/factory/unlock",
        json={"password": "Password@2026"},
        headers=cust_headers,
    )
    assert ok_unlock.status_code == 200
    f_tok = ok_unlock.json()["factory_token"]

    diag = client.get("/api/settings/factory/diagnostics", headers={**cust_headers, "X-Factory-Token": f_tok})
    assert diag.status_code == 200
    assert diag.json()["edition_code"] == "starter"
    assert "secret" not in str(diag.json()).lower()

    reset_res = client.post(
        "/api/settings/factory/reset-config",
        json={"password": "Password@2026", "confirm_phrase": "RESET_ORG_CONFIGURATION"},
        headers={**cust_headers, "X-Factory-Token": f_tok},
    )
    assert reset_res.status_code == 200
    # Verify edition & tournament data survived customer factory config reset
    ent_after = client.get("/api/subscriptions/entitlements", headers=cust_headers).json()
    assert ent_after["edition"]["code"] == "starter"
    assert ent_after["usage"]["active_tournaments"] == 1


def test_configuration_snapshots_scrub_secrets_preserve_entitlements_and_isolate_tenants(client):
    client.cookies.clear()
    super_headers = login_as(client, "superadmin")

    # Update basic location before snapshot
    client.put("/api/settings/basic", json={"location": "Mumbai Arena"}, headers=super_headers)

    snap_res = client.post(
        "/api/snapshots",
        json={"name": "Baseline Mumbai Config", "description": "Before test mutation"},
        headers=super_headers,
    )
    assert snap_res.status_code == 201, snap_res.text
    uid = snap_res.json()["snapshot_uid"]
    snap_str = str(snap_res.json()).lower()
    assert "hashed_password" not in snap_str
    assert "jwt_secret" not in snap_str

    # Mutate location & mode, compare against snapshot
    client.put("/api/settings/basic", json={"location": "Delhi Stadium"}, headers=super_headers)
    diff = client.get(f"/api/snapshots/{uid}/compare/live", headers=super_headers)
    assert diff.status_code == 200
    assert any(d["path"] == "organisation_profile.location" for d in diff.json()["diffs"])

    # Preview & restore snapshot -> captures automatic pre-restore snapshot and reverts location
    prev = client.get(f"/api/snapshots/{uid}/preview-restore", headers=super_headers)
    assert prev.status_code == 200
    assert "NOT a full database backup" in prev.json()["impact_notice"]

    rest = client.post(
        f"/api/snapshots/{uid}/restore",
        json={"password": "Cricket@2026", "confirm": True},
        headers=super_headers,
    )
    assert rest.status_code == 200
    settings_now = client.get("/api/settings", headers=super_headers).json()
    assert settings_now["organisation"]["location"] == "Mumbai Arena"

    # Attempted import containing commercial escalation or secrets is rejected
    bad_import = client.post(
        "/api/snapshots/import",
        json={
            "name": "Malicious Import",
            "data_json": {
                "schema_version": "1.0",
                "scope": "customer",
                "organisation_profile": {"name": "Hack", "edition": "enterprise"},
                "organisation_settings": {"interface_mode": "simple"},
            },
        },
        headers=super_headers,
    )
    assert bad_import.status_code == 400

    # Cross-tenant snapshot isolation check (kiran_riverdale or new org user cannot read Org 1 snapshot)
    kiran_login = client.post("/api/auth/login", json={"identifier": "kiran_riverdale", "password": "Password@2026"})
    if kiran_login.status_code == 200:
        other_headers = {"Authorization": f"Bearer {kiran_login.json()['access_token']}"}
        assert client.get(f"/api/snapshots/{uid}", headers=other_headers).status_code == 404


def test_phase7_public_analytics_sponsorship_and_finance(client):
    client.cookies.clear()
    headers = login_as(client, "superadmin")

    # 1. Public tournament portal exposes non-PII details when enabled
    pub = client.get("/api/public/tournaments/1")
    assert pub.status_code == 200
    pub_json = pub.json()
    assert pub_json["tournament"]["id"] == 1
    assert "owner_email" not in str(pub_json)

    # 2. Player Analytics (Demo org is on Professional Edition -> feature enabled)
    an = client.get("/api/tournaments/1/analytics", headers=headers)
    assert an.status_code == 200
    assert "data_completeness" in an.json()
    assert "player_stats" in an.json()

    # 3. Sponsorship & Financial Suite (Professional Edition)
    sp = client.post(
        "/api/tournaments/1/sponsors",
        json={"name": "Apex Sports", "tier": "title", "amount_inr": 150000.50},
        headers=headers,
    )
    assert sp.status_code == 201
    sp_id = sp.json()["id"]

    pl = client.post(
        f"/api/tournaments/1/sponsors/{sp_id}/placements",
        json={"slot": "broadcast_bug", "impressions_count": 2500},
        headers=headers,
    )
    assert pl.status_code == 201

    inc = client.post(
        "/api/tournaments/1/finance",
        json={"entry_type": "income", "category": "sponsorship", "description": "Title tranche 1", "amount_inr": 50000.25},
        headers=headers,
    )
    assert inc.status_code == 201
    exp = client.post(
        "/api/tournaments/1/finance",
        json={"entry_type": "expense", "category": "venue", "description": "Floodlights", "amount_inr": 12000.00},
        headers=headers,
    )
    assert exp.status_code == 201

    fin = client.get("/api/tournaments/1/finance", headers=headers)
    assert fin.status_code == 200
    summary = fin.json()["summary"]
    assert summary["total_income_inr"] == 50000.25
    assert summary["total_expense_inr"] == 12000.0
    assert summary["net_balance_inr"] == 38000.25
    assert summary["sponsor_commitments_inr"] == 150000.50
