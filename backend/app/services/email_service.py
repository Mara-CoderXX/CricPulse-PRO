from datetime import datetime, timezone
from email.message import EmailMessage
import html
import logging
import smtplib
from typing import Any, Dict, Iterable, Optional
from urllib.parse import urlencode
import httpx
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.models.system import SystemConfig

logger = logging.getLogger("cricpulse.email")
settings = get_settings()

_email_dispatch_log: list[dict] = []


def get_config_value(db: Optional[Session], key: str, default: str = "") -> str:
    if db is not None:
        try:
            row = db.query(SystemConfig).filter(SystemConfig.key == key).first()
            if row and row.value.strip():
                return row.value.strip()
        except Exception:
            pass
    env_val = getattr(settings, key.upper(), "")
    return (str(env_val) if env_val is not None else default or default).strip()


def snapshot_email_config(db: Optional[Session] = None) -> Dict[str, Any]:
    """Read email delivery settings while DB session is open so BackgroundTasks stay DB-independent."""
    use_tls_raw = get_config_value(db, "smtp_use_tls", "true" if settings.SMTP_USE_TLS else "false").lower()
    port_raw = get_config_value(db, "smtp_port", str(settings.SMTP_PORT or 587))
    try:
        smtp_port = int(port_raw)
    except ValueError:
        smtp_port = 587

    return {
        "api_key": get_config_value(db, "resend_api_key"),
        "email_from": get_config_value(db, "email_from", settings.EMAIL_FROM),
        "smtp_host": get_config_value(db, "smtp_host"),
        "smtp_port": smtp_port,
        "smtp_username": get_config_value(db, "smtp_username"),
        "smtp_password": get_config_value(db, "smtp_password"),
        "smtp_use_tls": use_tls_raw not in {"0", "false", "no"},
        "seller_alert_email": get_config_value(db, "seller_alert_email"),
    }


def is_resend_configured(db: Optional[Session] = None) -> bool:
    return bool(get_config_value(db, "resend_api_key"))


def is_smtp_configured(db: Optional[Session] = None) -> bool:
    return bool(get_config_value(db, "smtp_host"))


def get_email_transport_mode(db: Optional[Session] = None) -> str:
    if is_resend_configured(db):
        return "resend"
    if is_smtp_configured(db):
        return "smtp"
    return "local_log"


def get_recent_email_logs() -> list[dict]:
    return list(reversed(_email_dispatch_log[-25:]))


def get_email_transport_status(db: Optional[Session] = None) -> dict:
    return {
        "transport_mode": get_email_transport_mode(db),
        "resend_configured": is_resend_configured(db),
        "smtp_configured": is_smtp_configured(db),
        "email_from": get_config_value(db, "email_from", settings.EMAIL_FROM),
        "recent_emails": get_recent_email_logs(),
    }


def _record_dispatch(record: dict) -> dict:
    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        **record,
    }
    _email_dispatch_log.append(entry)
    return entry


def send_transactional_email(
    to_email: str,
    subject: str,
    html_body: str,
    db: Optional[Session] = None,
    config_override: Optional[Dict[str, Any]] = None,
) -> Dict[str, Optional[str]]:
    """Send email via Resend API, standard SMTP, or local development log."""
    cfg = config_override or snapshot_email_config(db)
    api_key = (cfg.get("api_key") or "").strip()
    smtp_host = (cfg.get("smtp_host") or "").strip()
    email_from = (cfg.get("email_from") or settings.EMAIL_FROM).strip()

    if api_key:
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": email_from,
                    "to": [to_email],
                    "subject": subject,
                    "html": html_body,
                },
                timeout=10.0,
            )
            if resp.status_code in (200, 201):
                data = resp.json()
                return _record_dispatch({
                    "to": to_email,
                    "subject": subject,
                    "mode": "resend",
                    "status": "sent",
                    "id": data.get("id"),
                })
            return _record_dispatch({
                "to": to_email,
                "subject": subject,
                "mode": "resend",
                "status": "failed",
                "detail": resp.text[:300],
            })
        except Exception as exc:
            return _record_dispatch({
                "to": to_email,
                "subject": subject,
                "mode": "resend",
                "status": "failed",
                "detail": str(exc),
            })

    if smtp_host:
        smtp_port = int(cfg.get("smtp_port") or 587)
        smtp_user = (cfg.get("smtp_username") or "").strip()
        smtp_pass = (cfg.get("smtp_password") or "").strip()
        use_tls = bool(cfg.get("smtp_use_tls", True))
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = email_from
            msg["To"] = to_email
            msg.set_content("View this message in an HTML-capable email client.")
            msg.add_alternative(html_body, subtype="html")
            with smtplib.SMTP(smtp_host, smtp_port, timeout=10.0) as server:
                if use_tls:
                    server.starttls()
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
            return _record_dispatch({
                "to": to_email,
                "subject": subject,
                "mode": "smtp",
                "status": "sent",
            })
        except Exception as exc:
            return _record_dispatch({
                "to": to_email,
                "subject": subject,
                "mode": "smtp",
                "status": "failed",
                "detail": str(exc),
            })

    logger.info("[Email Local Mode] To=%s Subject=%s", to_email, subject)
    return _record_dispatch({
        "to": to_email,
        "subject": subject,
        "mode": "local_log",
        "status": "queued_locally",
        "detail": "Configure Resend API Key or SMTP settings to send live emails.",
    })


def render_cricpulse_email(
    heading: str,
    body_html: str,
    action_url: Optional[str] = None,
    action_label: Optional[str] = None,
    footer_note: Optional[str] = None,
) -> str:
    safe_heading = html.escape(heading)
    btn_html = ""
    if action_url and action_label:
        safe_url = html.escape(action_url, quote=True)
        safe_label = html.escape(action_label)
        btn_html = (
            f'<div style="margin:22px 0;">'
            f'<a href="{safe_url}" style="display:inline-block;background:#0284c7;color:#ffffff;'
            f'text-decoration:none;font-weight:600;padding:11px 20px;border-radius:8px;font-size:14px;">'
            f'{safe_label}</a></div>'
        )
    footer_html = html.escape(footer_note or "CricPulse — Cricket Tournament Management Platform")
    return f"""
    <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:auto;background:#0f172a;color:#f8fafc;padding:28px;border-radius:14px;border:1px solid #1e293b;">
      <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#38bdf8;font-weight:700;margin-bottom:8px;">CricPulse</div>
      <h2 style="color:#f8fafc;margin:0 0 14px 0;font-size:20px;">{safe_heading}</h2>
      <div style="color:#cbd5e1;font-size:14px;line-height:1.6;">
        {body_html}
      </div>
      {btn_html}
      <hr style="border:none;border-top:1px solid #1e293b;margin:20px 0 12px 0;" />
      <p style="font-size:12px;color:#64748b;margin:0;">{footer_html}</p>
    </div>
    """


def send_password_reset_email(
    to_email: str,
    full_name: str,
    reset_token: str,
    app_public_url: str,
    config_override: Optional[Dict[str, Any]] = None,
) -> dict:
    base = app_public_url.rstrip("/")
    reset_url = f"{base}/forgot-password?{urlencode({'token': reset_token})}"
    body = (
        f"<p>Hi <strong>{html.escape(full_name)}</strong>,</p>"
        f"<p>We received a request to reset your CricPulse password. "
        f"Click the button below or paste this one-time reset token on the reset screen (valid for 1 hour):</p>"
        f'<div style="background:#020617;padding:12px;border-radius:8px;border:1px solid #334155;'
        f'font-family:monospace;font-size:13px;color:#38bdf8;word-break:break-all;">{html.escape(reset_token)}</div>'
    )
    return send_transactional_email(
        to_email,
        "Reset Your CricPulse Password",
        render_cricpulse_email("Password Reset Request", body, reset_url, "Reset Password"),
        config_override=config_override,
    )


def send_sales_inquiry_emails(
    buyer_email: str,
    buyer_name: str,
    reference_id: str,
    org_name: str,
    org_type: str,
    package_name: Optional[str],
    notes: Optional[str],
    seller_emails: Iterable[str],
    config_override: Optional[Dict[str, Any]] = None,
) -> None:
    pkg_label = html.escape(package_name or "Custom Package / Trial")
    buyer_body = (
        f"<p>Hi <strong>{html.escape(buyer_name)}</strong>,</p>"
        f"<p>We have received your CricPulse request for <strong>{html.escape(org_name)}</strong> "
        f"({pkg_label}).</p>"
        f'<p>Your inquiry reference is <strong style="color:#38bdf8;">{html.escape(reference_id)}</strong>. '
        f"Our onboarding desk will review and provision your workspace shortly.</p>"
    )
    send_transactional_email(
        buyer_email,
        f"CricPulse Inquiry Received ({reference_id})",
        render_cricpulse_email("Inquiry Received", buyer_body),
        config_override=config_override,
    )

    alert_recipients = {e.strip().lower() for e in seller_emails if e and e.strip()}
    extra_alert = (config_override or {}).get("seller_alert_email", "").strip().lower()
    if extra_alert:
        alert_recipients.add(extra_alert)

    if alert_recipients:
        notes_html = f"<p><strong>Notes:</strong> {html.escape(notes)}</p>" if notes else ""
        seller_body = (
            f"<p><strong>Reference:</strong> {html.escape(reference_id)}</p>"
            f"<p><strong>Contact:</strong> {html.escape(buyer_name)} ({html.escape(buyer_email)})</p>"
            f"<p><strong>Organisation:</strong> {html.escape(org_name)} ({html.escape(org_type)})</p>"
            f"<p><strong>Requested Package:</strong> {pkg_label}</p>"
            f"{notes_html}"
        )
        seller_html = render_cricpulse_email(
            f"New Buyer Inquiry: {org_name}",
            seller_body,
            footer_note="CricPulse Seller Control Centre Notification",
        )
        for admin_email in sorted(alert_recipients):
            send_transactional_email(
                admin_email,
                f"[CricPulse Seller] New Buyer Inquiry {reference_id}: {org_name}",
                seller_html,
                config_override=config_override,
            )


def send_customer_welcome_email(
    to_email: str,
    full_name: str,
    org_name: str,
    username: str,
    edition_name: str,
    sub_status: str,
    app_public_url: str,
    config_override: Optional[Dict[str, Any]] = None,
) -> dict:
    login_url = f"{app_public_url.rstrip('/')}/login"
    body = (
        f"<p>Hi <strong>{html.escape(full_name)}</strong>,</p>"
        f"<p>Your organisation workspace <strong>{html.escape(org_name)}</strong> has been provisioned on "
        f"<strong>{html.escape(edition_name)}</strong> ({html.escape(sub_status)}).</p>"
        f"<p><strong>Username:</strong> <code>{html.escape(username)}</code><br />"
        f"Use the password set during provisioning (or Password Reset if needed) to sign in and complete your setup wizard.</p>"
    )
    return send_transactional_email(
        to_email,
        f"Welcome to CricPulse — {org_name}",
        render_cricpulse_email("Organisation Provisioned", body, login_url, "Open CricPulse"),
        config_override=config_override,
    )


def send_staff_invite_email(
    to_email: str,
    full_name: str,
    org_name: str,
    role_name: str,
    username: str,
    reset_token: str,
    app_public_url: str,
    config_override: Optional[Dict[str, Any]] = None,
) -> dict:
    activate_url = f"{app_public_url.rstrip('/')}/forgot-password?{urlencode({'token': reset_token})}"
    body = (
        f"<p>Hi <strong>{html.escape(full_name)}</strong>,</p>"
        f"<p>You have been invited to <strong>{html.escape(org_name)}</strong> as <strong>{html.escape(role_name)}</strong>.</p>"
        f"<p><strong>Username:</strong> <code>{html.escape(username)}</code></p>"
        f"<p>Click below to set your personal password and sign in (link expires in 24 hours):</p>"
    )
    return send_transactional_email(
        to_email,
        f"You're invited to {org_name} on CricPulse",
        render_cricpulse_email("Staff Account Invitation", body, activate_url, "Set Password & Join"),
        config_override=config_override,
    )


def send_bidder_pass_email(
    to_email: str,
    bidder_name: str,
    team_name: str,
    tournament_name: str,
    pass_code: str,
    activation_token: str,
    bidder_number: int,
    expires_at_iso: str,
    app_public_url: str,
    config_override: Optional[Dict[str, Any]] = None,
) -> dict:
    activate_url = (
        f"{app_public_url.rstrip('/')}/register/team?"
        f"{urlencode({'pass_code': pass_code, 'activation_token': activation_token})}"
    )
    body = (
        f"<p>Hi <strong>{html.escape(bidder_name)}</strong>,</p>"
        f"<p>Your team bidder pass for <strong>{html.escape(team_name)}</strong> in "
        f"<strong>{html.escape(tournament_name)}</strong> (Bidder #{bidder_number}) is ready.</p>"
        f'<div style="background:#020617;padding:12px;border-radius:8px;border:1px solid #334155;font-size:13px;">'
        f"<div>Pass Code: <strong style='color:#38bdf8;font-family:monospace;'>{html.escape(pass_code)}</strong></div>"
        f"<div>Activation Token: <code style='color:#cbd5e1;'>{html.escape(activation_token)}</code></div>"
        f"<div style='color:#94a3b8;font-size:11px;margin-top:4px;'>Expires: {html.escape(expires_at_iso)}</div></div>"
    )
    return send_transactional_email(
        to_email,
        f"CricPulse Bidder Pass for {team_name} ({pass_code})",
        render_cricpulse_email("Team Bidder Pass Ready", body, activate_url, "Activate Bidder Pass"),
        config_override=config_override,
    )


def send_license_receipt_email(
    to_email: str,
    buyer_name: str,
    organization: str,
    plan_name: str,
    license_key: str,
    amount_inr: float,
    db: Optional[Session] = None,
) -> dict:
    body = (
        f"<p>Hi <strong>{html.escape(buyer_name)}</strong>,</p>"
        f"<p>Thank you for activating <strong>{html.escape(plan_name)}</strong> for <strong>{html.escape(organization)}</strong>.</p>"
        f'<div style="background:#020617;padding:16px;border-radius:10px;border:1px solid #38bdf8;margin:18px 0;">'
        f'<div style="font-size:12px;color:#94a3b8;text-transform:uppercase;">Official License Key</div>'
        f'<div style="font-size:22px;font-weight:bold;color:#38bdf8;font-family:monospace;margin-top:4px;">{html.escape(license_key)}</div>'
        f'<div style="font-size:13px;color:#cbd5e1;margin-top:6px;">Amount Paid: ₹{int(amount_inr):,}</div>'
        f"</div>"
    )
    return send_transactional_email(
        to_email,
        f"Your CricPulse License Key: {license_key}",
        render_cricpulse_email("CricPulse Commercial License Activated", body),
        db=db,
    )
