import app.core.database as db_mod
from datetime import datetime, timedelta, timezone
from app.models.player import PlayerRegistrationLink
from app.tests.helpers import login_as


def test_team_desk_registration_and_bidder_pass_lifecycle(client):
    client.cookies.clear()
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
    # Public self-registration of teams is disabled (desk-only workflow)
    unauth = client.post("/api/teams/register", json=payload)
    assert unauth.status_code in (401, 403)

    op_headers = login_as(client, "operator")
    res = client.post("/api/teams/register", headers=op_headers, json=payload)
    assert res.status_code == 201, res.text
    team = res.json()
    assert team["status"] == "registered"
    assert team["registration_code"].startswith("REG-T-")
    assert team["qr_code_path"]

    # Duplicate team name in same tournament rejected
    dup = client.post("/api/teams/register", headers=op_headers, json=payload)
    assert dup.status_code == 409

    # Issue bidder pass prior to approval -> activation fails until team is approved
    pass_res = client.post(
        f"/api/teams/{team['id']}/bidder-passes",
        headers=op_headers,
        json={
            "authorised_bidder_name": "Vikram Patil",
            "authorised_email": "bidder.kr@example.com",
            "authorised_phone": "+91-9899999992",
            "expires_in_hours": 48,
        },
    )
    assert pass_res.status_code == 201, pass_res.text
    pass_data = pass_res.json()
    assert "password" not in str({k: v for k, v in pass_data.items() if k != "instructions"}).lower()
    act_before = client.post(
        "/api/teams/bidder-passes/activate",
        json={"pass_code": pass_data["pass_code"], "activation_token": pass_data["activation_token"], "password": "BidderPass@2026"},
    )
    assert act_before.status_code == 403

    # Approve team -> activation works cleanly
    approved = client.post(
        f"/api/teams/{team['id']}/decision",
        headers=op_headers,
        json={"decision": "approved"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"
    assert approved.json()["remaining_purse"] == 10000000.0

    act_ok = client.post(
        "/api/teams/bidder-passes/activate",
        json={"pass_code": pass_data["pass_code"], "activation_token": pass_data["activation_token"], "password": "BidderPass@2026"},
    )
    assert act_ok.status_code == 200
    assert act_ok.json()["access_token"]

    # Revoking pass prevents any future activation/reuse
    rev = client.post(f"/api/teams/bidder-passes/{pass_data['id']}/revoke", headers=op_headers)
    assert rev.status_code == 200
    assert rev.json()["status"] == "revoked"
    act_revoked = client.post(
        "/api/teams/bidder-passes/activate",
        json={"pass_code": pass_data["pass_code"], "activation_token": pass_data["activation_token"], "password": "BidderPass@2026"},
    )
    assert act_revoked.status_code == 403


def test_player_qr_registration_duplicate_expiry_and_approval_workflow(client):
    client.cookies.clear()
    op_headers = login_as(client, "operator")

    # 1. Legacy/direct player registration still works & requires operator approval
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

    dup = client.post("/api/players/register", json=payload)
    assert dup.status_code == 409

    # Unauthorised user cannot approve player
    team_headers = login_as(client, "owner_rs")
    assert client.post(f"/api/players/{player['id']}/decision", headers=team_headers, json={"decision": "approved"}).status_code == 403

    dec = client.post(
        f"/api/players/{player['id']}/decision",
        headers=op_headers,
        json={"decision": "approved", "base_price": 300000},
    )
    assert dec.status_code == 200
    assert dec.json()["status"] == "approved"
    assert dec.json()["base_price"] == 300000.0

    # 2. Tokenised Player QR link workflow
    qr_link = client.post(
        "/api/players/registration-links",
        headers=op_headers,
        json={"tournament_id": 1, "label": "District Open Trials", "expires_in_hours": 24, "max_submissions": 2},
    )
    assert qr_link.status_code == 201, qr_link.text
    token = qr_link.json()["token"]

    info = client.get(f"/api/players/qr-info/{token}")
    assert info.status_code == 200
    assert info.json()["label"] == "District Open Trials"

    qr_sub = client.post(
        f"/api/players/register-qr/{token}",
        json={
            "full_name": "Shubham Mane",  # Same name as existing, different phone -> allowed without assuming same person!
            "mobile": "+91-9777777771",
            "email": "shubham.qr2@example.com",
            "city": "Pune",
            "primary_role": "Batsman",
        },
    )
    assert qr_sub.status_code == 201, qr_sub.text
    assert qr_sub.json()["status"] == "pending"
    assert qr_sub.json()["duplicate_flagged"] is False

    # Same name + same mobile -> flagged for admin review!
    qr_sub2 = client.post(
        f"/api/players/register-qr/{token}",
        json={
            "full_name": "Shubham Mane",
            "mobile": "+91-9888888881",
            "email": "shubham.qr3@example.com",
            "city": "Satara",
            "primary_role": "All-rounder",
        },
    )
    assert qr_sub2.status_code == 201
    assert qr_sub2.json()["duplicate_flagged"] is True

    # Max submissions (2) reached -> 3rd blocked!
    qr_sub3 = client.post(
        f"/api/players/register-qr/{token}",
        json={
            "full_name": "Extra Player",
            "mobile": "+91-9666666661",
            "email": "extra.qr@example.com",
            "city": "Pune",
            "primary_role": "Bowler",
        },
    )
    assert qr_sub3.status_code == 409

    # Revoking or expiring link blocks submissions
    rev_link = client.post(f"/api/players/registration-links/{qr_link.json()['id']}/revoke", headers=op_headers)
    assert rev_link.status_code == 200
    assert client.get(f"/api/players/qr-info/{token}").status_code == 404

    # Expired link also rejected (410)
    db = db_mod.SessionLocal()
    try:
        db.add(
            PlayerRegistrationLink(
                organisation_id=1,
                tournament_id=1,
                token="expired-qr-test-tok",
                label="Expired Trial",
                is_active=True,
                expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
                required_fields_json=["full_name", "mobile", "email", "city"],
            )
        )
        db.commit()
    finally:
        db.close()
    assert client.post(
        "/api/players/register-qr/expired-qr-test-tok",
        json={"full_name": "Late Player", "mobile": "+91-9555555555", "email": "late@example.com", "city": "Pune"},
    ).status_code == 410
