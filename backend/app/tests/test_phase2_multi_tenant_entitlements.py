from datetime import datetime, timedelta, timezone
import app.core.database as db_mod
from app.core.security import hash_password
from app.models.auth import Role, User
from app.models.commercial import (
    Addon,
    CustomEntitlement,
    Edition,
    Feature,
    OrganisationAddon,
    OrganisationSubscription,
)
from app.models.tenant import Organisation, OrganisationMember
from app.models.tournament import AuctionSetting, Tournament
from app.services.entitlements import evaluate_organisation_entitlements
from app.services.feature_registry import validate_feature_dependencies
from app.tests.helpers import login_as


def _create_org_with_admin(db, name: str, slug: str, username: str, edition_code: str = "starter", limits_override: dict | None = None):
    role = db.query(Role).filter(Role.name == "org_admin").first()
    ed = db.query(Edition).filter(Edition.code == edition_code).first()
    assert ed is not None

    org = Organisation(
        name=name,
        slug=slug,
        org_type="club",
        status="active",
        default_interface_mode="simple",
        onboarding_completed=True,
    )
    db.add(org)
    db.flush()

    user = User(
        email=f"{username}@example.org",
        username=username,
        full_name=f"{name} Admin",
        hashed_password=hash_password("Cricket@2026"),
        role_id=role.id,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.flush()

    db.add(OrganisationMember(organisation_id=org.id, user_id=user.id, role_id=role.id, is_default=True, is_active=True))
    now = datetime.now(timezone.utc)
    gf_limits = dict(ed.limits_json or {})
    if limits_override:
        gf_limits.update(limits_override)

    sub = OrganisationSubscription(
        organisation_id=org.id,
        edition_id=ed.id,
        billing_cycle="monthly",
        status="active",
        started_at=now,
        expires_at=now + timedelta(days=30),
        grandfathered_limits_json=gf_limits,
    )
    db.add(sub)
    db.commit()
    return org.id, user.id


def test_starter_feature_gating_addon_and_dependencies(client):
    db = db_mod.SessionLocal()
    try:
        org_id, _ = _create_org_with_admin(db, "Village Cricket Club", "village-club", "village_admin", "starter")
        t = Tournament(organisation_id=org_id, name="Village Cup", short_name="VC", city="Satara", status="registration_open")
        db.add(t)
        db.flush()
        db.add(AuctionSetting(tournament_id=t.id))
        db.commit()
        t_id = t.id
    finally:
        db.close()

    headers = login_as(client, "village_admin")

    # 1. Starter cannot trigger OBS overlay (requires obs_integration)
    res_obs = client.post(f"/api/auction/{t_id}/overlay", headers=headers, json={"active_overlay": "live"})
    assert res_obs.status_code == 402
    assert res_obs.json()["detail"]["code"] == "FEATURE_NOT_ENTITLED"
    assert res_obs.json()["detail"]["required_feature"] == "obs_integration"

    # 2. Granting OBS add-on WITHOUT broadcast_studio does not activate obs_integration (dependency rule!)
    db = db_mod.SessionLocal()
    try:
        obs_addon = db.query(Addon).filter(Addon.code == "addon_obs_integration").first()
        db.add(OrganisationAddon(organisation_id=org_id, addon_id=obs_addon.id, source="purchased", status="active"))
        db.commit()
        ent = evaluate_organisation_entitlements(db, org_id)
        assert "obs_integration" not in ent["enabled_features"]
        assert "prerequisite" in ent["unavailable_features"]["obs_integration"].lower()

        # Now grant broadcast_studio add-on -> BOTH broadcast_studio and obs_integration activate!
        bc_addon = db.query(Addon).filter(Addon.code == "addon_broadcast_studio").first()
        db.add(OrganisationAddon(organisation_id=org_id, addon_id=bc_addon.id, source="purchased", status="active"))
        db.commit()
        ent2 = evaluate_organisation_entitlements(db, org_id)
        assert "broadcast_studio" in ent2["enabled_features"]
        assert "obs_integration" in ent2["enabled_features"]
    finally:
        db.close()

    res_obs_ok = client.post(f"/api/auction/{t_id}/overlay", headers=headers, json={"active_overlay": "live"})
    assert res_obs_ok.status_code == 200


def test_usage_limits_and_grandfathered_edition_changes(client):
    db = db_mod.SessionLocal()
    try:
        org_id, _ = _create_org_with_admin(
            db,
            "Taluka Club",
            "taluka-club",
            "taluka_admin",
            "starter",
            limits_override={"max_active_tournaments": 1, "max_players_per_tournament": 2},
        )
    finally:
        db.close()

    headers = login_as(client, "taluka_admin")

    # 1. Create first tournament succeeds
    t1 = client.post("/api/tournaments", headers=headers, json={"name": "Taluka Cup 1", "short_name": "TC1", "city": "Karad"})
    assert t1.status_code == 201
    t1_id = t1.json()["id"]

    # 2. Create second active tournament blocked by limit (1/1)
    t2 = client.post("/api/tournaments", headers=headers, json={"name": "Taluka Cup 2", "short_name": "TC2", "city": "Karad"})
    assert t2.status_code == 402
    assert t2.json()["detail"]["code"] == "USAGE_LIMIT_EXCEEDED"

    # 3. Register players up to limit (2), 3rd fails
    for i in (1, 2):
        r = client.post(
            "/api/players/register",
            json={
                "tournament_id": t1_id,
                "full_name": f"Player {i}",
                "mobile": f"+91-900000000{i}",
                "email": f"tp{i}@example.org",
                "city": "Karad",
            },
        )
        assert r.status_code == 201
    r3 = client.post(
        "/api/players/register",
        json={
            "tournament_id": t1_id,
            "full_name": "Player 3",
            "mobile": "+91-9000000003",
            "email": "tp3@example.org",
            "city": "Karad",
        },
    )
    assert r3.status_code == 402
    assert r3.json()["detail"]["code"] == "USAGE_LIMIT_EXCEEDED"

    # 4. Mutate Starter edition default limit -> existing grandfathered customer retains limit=2!
    db = db_mod.SessionLocal()
    try:
        starter = db.query(Edition).filter(Edition.code == "starter").first()
        new_limits = dict(starter.limits_json)
        new_limits["max_players_per_tournament"] = 500
        starter.limits_json = new_limits
        db.commit()

        ent = evaluate_organisation_entitlements(db, org_id)
        assert ent["limits"]["max_players_per_tournament"] == 2
    finally:
        db.close()


def test_cross_tenant_isolation_and_suspended_org(client):
    db = db_mod.SessionLocal()
    try:
        org_a_id, _ = _create_org_with_admin(db, "Org Alpha", "org-alpha", "alpha_admin", "professional")
        org_b_id, _ = _create_org_with_admin(db, "Org Beta", "org-beta", "beta_admin", "professional")
    finally:
        db.close()

    h_a = login_as(client, "alpha_admin")
    h_b = login_as(client, "beta_admin")

    ta = client.post("/api/tournaments", headers=h_a, json={"name": "Alpha League", "short_name": "AL", "city": "Mumbai"})
    assert ta.status_code == 201
    ta_id = ta.json()["id"]

    # Org B cannot mutate Org A's tournament, start auction, view reports, or import players
    assert client.patch(f"/api/tournaments/{ta_id}", headers=h_b, json={"city": "Hacked"}).status_code == 403
    assert client.post(f"/api/auction/{ta_id}/start", headers=h_b).status_code == 403
    assert client.get(f"/api/reports/{ta_id}/summary", headers=h_b).status_code == 403
    assert client.get(f"/api/reports/{ta_id}/audit-logs", headers=h_b).status_code == 403

    # Suspending Org A blocks feature access without deleting tournament data
    db = db_mod.SessionLocal()
    try:
        org_a = db.query(Organisation).filter(Organisation.id == org_a_id).first()
        org_a.status = "suspended"
        db.commit()
    finally:
        db.close()

    suspended_start = client.post(f"/api/auction/{ta_id}/start", headers=h_a)
    assert suspended_start.status_code == 402

    # Data remains intact
    db = db_mod.SessionLocal()
    try:
        assert db.query(Tournament).filter(Tournament.id == ta_id).first() is not None
        fmap = {f.key: f for f in db.query(Feature).all()}
        ok, missing = validate_feature_dependencies({"obs_integration"}, fmap)
        assert ok is False
        assert "broadcast_studio" in missing["obs_integration"]
    finally:
        db.close()
