from app.tests.helpers import login_as


def test_login_logout_and_invalid_credentials(client):
    bad = client.post("/api/auth/login", json={"identifier": "superadmin", "password": "wrong"})
    assert bad.status_code == 401

    headers = login_as(client, "superadmin")
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["role_name"] == "super_admin"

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


def test_5_role_rbac_enforcement(client):
    viewer_headers = login_as(client, "viewer")
    player_headers = login_as(client, "player1")
    team_headers = login_as(client, "bidder_rs")
    operator_headers = login_as(client, "operator")

    # Viewer, player, and team cannot create tournaments or start auction
    for h in (viewer_headers, player_headers, team_headers):
        r1 = client.post(
            "/api/tournaments",
            headers=h,
            json={"name": "Hack Cup", "short_name": "HC", "city": "Pune"},
        )
        assert r1.status_code == 403

        r2 = client.post("/api/auction/1/start", headers=h)
        assert r2.status_code == 403

    # Operator cannot access Super Admin-only restore backup endpoint
    op_restore = client.post("/api/system/backups/nonexistent.db/restore", headers=operator_headers)
    assert op_restore.status_code == 403

    # Operator CAN view dashboard summary
    summary = client.get("/api/tournaments/1/dashboard-summary", headers=operator_headers)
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

    new_login = client.post(
        "/api/auth/login",
        json={"identifier": "viewer@cricpulse.local", "password": "NewViewer@2026"},
    )
    assert new_login.status_code == 200


def test_profile_update_and_change_password_all_roles(client):
    accounts = [
        ("bidder_rs", "Cricket@2026", "team"),
        ("player1", "Cricket@2026", "player"),
        ("viewer", "NewViewer@2026", "viewer"),
        ("operator", "Cricket@2026", "operator"),
    ]
    for username, pw, expected_role in accounts:
        headers = login_as(client, username, pw)
        upd = client.patch(
            "/api/auth/me",
            headers=headers,
            json={
                "full_name": f"Updated {expected_role.title()}",
                "phone": "+91 9876543210",
                "locale": "hi-IN",
                "timezone": "Asia/Kolkata",
            },
        )
        assert upd.status_code == 200, upd.text
        data = upd.json()
        assert data["full_name"] == f"Updated {expected_role.title()}"
        assert data["phone"] == "+91 9876543210"
        assert data["locale"] == "hi-IN"
        assert data["role_name"] == expected_role

    # Team bidder user changes password securely (and rejects wrong current password)
    team_headers = login_as(client, "bidder_rs", "Cricket@2026")
    bad_pw = client.post(
        "/api/auth/change-password",
        headers=team_headers,
        json={"current_password": "wrong-password", "new_password": "NewTeamPass@2026"},
    )
    assert bad_pw.status_code == 400

    ok_pw = client.post(
        "/api/auth/change-password",
        headers=team_headers,
        json={"current_password": "Cricket@2026", "new_password": "NewTeamPass@2026"},
    )
    assert ok_pw.status_code == 200

    # Login succeeds with new password and fails with old password
    old_login = client.post(
        "/api/auth/login",
        json={"identifier": "bidder_rs", "password": "Cricket@2026"},
    )
    assert old_login.status_code == 401

    good_login = client.post(
        "/api/auth/login",
        json={"identifier": "bidder_rs", "password": "NewTeamPass@2026"},
    )
    assert good_login.status_code == 200
