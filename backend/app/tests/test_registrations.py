from app.tests.helpers import login_as


def test_team_registration_duplicate_and_approval_workflow(client):
    payload = {
        "tournament_id": 1,
        "name": "Kolhapur Royals",
        "short_name": "KR",
        "owner_name": "Suryakant Patil",
        "owner_phone": "+91-9899999991",
        "owner_email": "owner.kr@example.com",
        "city": "Kolhapur",
        "owner_password": "TeamKR@2026",
    }
    res = client.post("/api/teams/register", json=payload)
    assert res.status_code == 201, res.text
    team = res.json()
    assert team["status"] == "pending"
    assert team["registration_code"].startswith("REG-T-")
    assert team["qr_code_path"]

    # Duplicate team name in same tournament rejected
    dup = client.post("/api/teams/register", json=payload)
    assert dup.status_code == 409

    # Registration manager approves team
    reg_headers = login_as(client, "registrar")
    approved = client.post(
        f"/api/teams/{team['id']}/decision",
        headers=reg_headers,
        json={"decision": "approved"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"
    assert approved.json()["remaining_purse"] == 10000000.0


def test_player_registration_duplicate_and_approval_workflow(client):
    payload = {
        "tournament_id": 1,
        "full_name": "Shubham Mane",
        "mobile": "+91-9888888881",
        "email": "shubham.mane@example.com",
        "city": "Satara",
        "primary_role": "All-rounder",
        "classification": "District",
        "password": "Player@2026",
    }
    res = client.post("/api/players/register", json=payload)
    assert res.status_code == 201, res.text
    player = res.json()
    assert player["status"] == "pending"
    assert player["player_code"]
    assert player["qr_code_path"]

    # Duplicate email prevented
    dup = client.post("/api/players/register", json=payload)
    assert dup.status_code == 409

    # Admin approves and sets base price
    admin_headers = login_as(client, "tadmin")
    dec = client.post(
        f"/api/players/{player['id']}/decision",
        headers=admin_headers,
        json={"decision": "approved", "base_price": 300000},
    )
    assert dec.status_code == 200
    assert dec.json()["status"] == "approved"
    assert dec.json()["base_price"] == 300000.0
