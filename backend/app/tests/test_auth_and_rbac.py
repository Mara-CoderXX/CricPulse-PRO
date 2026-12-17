from app.tests.helpers import login_as


def test_login_logout_and_invalid_credentials(client):
    # Invalid password rejected
    bad = client.post("/api/auth/login", json={"identifier": "superadmin", "password": "wrong"})
    assert bad.status_code == 401

    # Valid login works and returns user + token
    headers = login_as(client, "superadmin")
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["role_name"] == "super_admin"

    # Logout revokes JWT session immediately
    out = client.post("/api/auth/logout", headers=headers)
    assert out.status_code == 200
    me_after = client.get("/api/auth/me", headers=headers)
    assert me_after.status_code == 401


def test_self_registration_cannot_escalate_privileges(client):
    res = client.post(
        "/api/auth/register",
        json={
            "email": "attacker@example.com",
            "username": "attacker",
            "full_name": "Attacker",
            "password": "Password123",
            "role_name": "super_admin",
        },
    )
    assert res.status_code == 403


def test_rbac_enforcement_across_roles(client):
    viewer_headers = login_as(client, "viewer")
    player_headers = login_as(client, "player1")
    bidder_headers = login_as(client, "bidder_rs")
    admin_headers = login_as(client, "tadmin")

    # Viewer and player cannot create tournaments or start auction
    for h in (viewer_headers, player_headers, bidder_headers):
        r1 = client.post(
            "/api/tournaments",
            headers=h,
            json={"name": "Hack Cup", "short_name": "HC", "city": "Pune"},
        )
        assert r1.status_code == 403

        r2 = client.post("/api/auction/1/start", headers=h)
        assert r2.status_code == 403

    # Tournament admin CAN inspect audit logs and dashboard summary
    summary = client.get("/api/tournaments/1/dashboard-summary", headers=admin_headers)
    assert summary.status_code == 200
    assert summary.json()["approved_teams"] >= 5


def test_password_reset_flow(client):
    req = client.post("/api/auth/password-reset/request", json={"email": "viewer@cricpulse.local"})
    assert req.status_code == 200
    token = req.json()["reset_token"]
    assert token

    conf = client.post(
        "/api/auth/password-reset/confirm",
        json={"token": token, "new_password": "NewViewer@2026"},
    )
    assert conf.status_code == 200

    # New password works
    new_login = client.post(
        "/api/auth/login",
        json={"identifier": "viewer@cricpulse.local", "password": "NewViewer@2026"},
    )
    assert new_login.status_code == 200
