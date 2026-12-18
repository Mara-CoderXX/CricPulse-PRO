import io
from PIL import Image
import pytest
from starlette.websockets import WebSocketDisconnect

import app.core.database as db_mod
from app.core.config import Settings
from app.models.auction import AuctionAuditEvent
from app.models.auth import PasswordResetToken
from app.tests.helpers import login_as


def test_production_secret_and_demo_seeding_validation(monkeypatch):
    monkeypatch.delenv("AUTO_SEED_DEMO", raising=False)
    monkeypatch.delenv("SECRET_KEY", raising=False)
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="dev-super-secret-key-change-in-production-cricpulse-2026",
            AUTO_SEED_DEMO=False,
        ).validate_production_security()

    with pytest.raises(RuntimeError, match="AUTO_SEED_DEMO"):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="a" * 40,
            AUTO_SEED_DEMO=True,
        ).validate_production_security()

    ok_prod = Settings(ENVIRONMENT="production", SECRET_KEY="x" * 48)
    assert ok_prod.AUTO_SEED_DEMO is False
    ok_prod.validate_production_security()


def test_refresh_token_rotation_and_reuse_detection(client):
    login_resp = client.post("/api/auth/login", json={"identifier": "operator", "password": "Cricket@2026"})
    assert login_resp.status_code == 200
    data1 = login_resp.json()
    refresh1 = data1["refresh_token"]
    access1 = data1["access_token"]

    # Rotate refresh token
    ref_resp = client.post("/api/auth/refresh", json={"refresh_token": refresh1})
    assert ref_resp.status_code == 200
    data2 = ref_resp.json()
    refresh2 = data2["refresh_token"]
    access2 = data2["access_token"]
    assert refresh2 != refresh1

    # Old access token should be revoked after rotation
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {access1}"}).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {access2}"}).status_code == 200

    # Replay old refresh1 -> reuse detection revokes entire token family (including access2/refresh2)
    replay = client.post("/api/auth/refresh", json={"refresh_token": refresh1})
    assert replay.status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {access2}"}).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": refresh2}).status_code == 401


def test_password_reset_token_is_hashed_in_db(client):
    req = client.post("/api/auth/password-reset/request", json={"email": "operator@cricpulse.local"})
    assert req.status_code == 200
    raw_token = req.json()["reset_token"]
    assert raw_token

    db = db_mod.SessionLocal()
    try:
        row = db.query(PasswordResetToken).order_by(PasswordResetToken.id.desc()).first()
        assert row is not None
        assert row.token is None
        assert row.token_hash and row.token_hash != raw_token
    finally:
        db.close()


def test_websocket_authentication_and_broadcast_ssrf_guards(client):
    # Unauthenticated WS connections to operational endpoints must be rejected
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/auction/1"):
            pass

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/match/1"):
            pass

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/broadcast/stream"):
            pass

    # Viewer cannot open broadcast relay
    viewer_tok = login_as(client, "viewer")["Authorization"].split(" ", 1)[1]
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/ws/broadcast/stream?token={viewer_tok}"):
            pass

    # Operator authenticated on broadcast relay cannot target loopback/private RTMP URLs
    op_tok = login_as(client, "operator")["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/broadcast/stream?token={op_tok}") as ws:
        ws.send_json({"rtmp_url": "rtmp://127.0.0.1:1935/live/secret_key"})
        err_msg = ws.receive_json()
        assert err_msg["status"] == "error"
        assert "blocked" in err_msg["message"].lower()
        assert "secret_key" not in err_msg["message"]


def test_upload_validation_and_private_doc_protection(client):
    op_headers = login_as(client, "operator")

    # Reject fake PNG containing executable/SVG bytes
    fake_png = client.post(
        "/api/teams/1/logo",
        headers=op_headers,
        files={"file": ("evil.png", b"<svg onload=alert(1)></svg>", "image/png")},
    )
    assert fake_png.status_code == 400

    # Accept valid PNG image
    buf = io.BytesIO()
    Image.new("RGB", (16, 16), color="blue").save(buf, format="PNG")
    good_png = client.post(
        "/api/teams/1/logo",
        headers=op_headers,
        files={"file": ("logo.png", buf.getvalue(), "image/png")},
    )
    assert good_png.status_code == 200
    assert good_png.json()["logo_url"].startswith("/uploads/logos/")

    # Private /uploads/docs requires authentication
    client.cookies.clear()
    unauth_doc = client.get("/uploads/docs/nonexistent.pdf")
    assert unauth_doc.status_code == 401


def test_pii_redacted_for_public_and_auction_audit_events_recorded(client):
    client.cookies.clear()
    public_teams = client.get("/api/teams?tournament_id=1")
    assert public_teams.status_code == 200
    for t in public_teams.json():
        assert t["owner_email"] == ""
        assert t["owner_phone"] == ""
        assert t["bidders"] == []

    op_headers = login_as(client, "operator")
    auth_teams = client.get("/api/teams?tournament_id=1", headers=op_headers)
    assert auth_teams.status_code == 200
    assert auth_teams.json()[0]["owner_email"] != ""

    start = client.post("/api/auction/1/start", headers=op_headers)
    assert start.status_code == 200
    assert start.json()["seq"] >= 1

    db = db_mod.SessionLocal()
    try:
        events_count = db.query(AuctionAuditEvent).count()
        assert events_count >= 1
    finally:
        db.close()
