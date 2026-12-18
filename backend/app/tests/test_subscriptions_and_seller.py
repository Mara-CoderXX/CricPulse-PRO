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


def test_transactional_emails_smtp_reset_inquiry_and_seller_status(client, monkeypatch):
    from app.services import email_service

    # 1. Verify SMTP fallback transport sends cleanly when SMTP host is configured (mocked socket)
    sent_messages = []

    class DummySMTP:
        def __init__(self, host, port, timeout=10.0):
            self.host = host
            self.port = port
            self.tls = False
            self.logged_in = None

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def starttls(self):
            self.tls = True

        def login(self, user, pw):
            self.logged_in = (user, pw)

        def send_message(self, msg):
            sent_messages.append({"to": msg["To"], "subject": msg["Subject"], "body": msg.get_body(preferencelist=("html",)).get_content()})

    monkeypatch.setattr(email_service.smtplib, "SMTP", DummySMTP)
    smtp_res = email_service.send_transactional_email(
        "coach@club.in",
        "SMTP Verification",
        "<p>Hello Cricket</p>",
        config_override={
            "api_key": "",
            "smtp_host": "smtp.example.org",
            "smtp_port": 587,
            "smtp_username": "mailer",
            "smtp_password": "app-password",
            "smtp_use_tls": True,
            "email_from": "CricPulse <no-reply@cricpulse.local>",
        },
    )
    assert smtp_res["mode"] == "smtp"
    assert smtp_res["status"] == "sent"
    assert len(sent_messages) == 1
    assert sent_messages[0]["to"] == "coach@club.in"

    # 2. Password reset request dispatches email log entry & public sales inquiry alerts buyer + seller
    email_service._email_dispatch_log.clear()
    pr = client.post("/api/auth/password-reset/request", json={"email": "operator@cricpulse.local"})
    assert pr.status_code == 200
    inq = client.post(
        "/api/public/sales-inquiry",
        json={
            "full_name": "Rohan <script>",
            "email": "rohan@academy.in",
            "organisation_name": "Pune Cricket Academy",
            "organisation_type": "academy",
            "interested_package": "league",
            "notes": "Need auction + match scoring",
        },
    )
    assert inq.status_code == 201
    recent = email_service.get_recent_email_logs()
    subjects = [m["subject"] for m in recent]
    assert any("Reset Your CricPulse Password" in s for s in subjects)
    assert any("CricPulse Inquiry Received" in s for s in subjects)
    assert any("[CricPulse Seller] New Buyer Inquiry" in s for s in subjects)

    # 3. Seller Control Centre email status & test endpoint via seeded seller account
    s_login = client.post("/api/seller/auth/login", json={"identifier": "seller", "password": "Seller@2026"})
    assert s_login.status_code == 200, s_login.text
    s_headers = {"Authorization": f"Bearer {s_login.json()['access_token']}"}
    st = client.get("/api/seller/email-status", headers=s_headers)
    assert st.status_code == 200
    assert st.json()["transport_mode"] in {"local_log", "resend", "smtp"}

    test_send = client.post(
        "/api/seller/email-status/test",
        headers=s_headers,
        json={"to_email": "verify@cricpulse.local"},
    )
    assert test_send.status_code == 200
    assert test_send.json()["to"] == "verify@cricpulse.local"
