import logging
from typing import Dict, Optional
import httpx
from app.core.config import get_settings

logger = logging.getLogger("cricpulse.email")
settings = get_settings()

# Stores recent local/live email dispatch records for Super Admin visibility
_email_dispatch_log: list[dict] = []


def is_resend_configured() -> bool:
    return bool(settings.RESEND_API_KEY.strip())


def get_recent_email_logs() -> list[dict]:
    return list(reversed(_email_dispatch_log[-25:]))


def send_transactional_email(
    to_email: str,
    subject: str,
    html_body: str,
) -> Dict[str, Optional[str]]:
    """Send email via Resend REST API when RESEND_API_KEY is configured, else log locally."""
    if not is_resend_configured():
        record = {
            "to": to_email,
            "subject": subject,
            "mode": "local_log",
            "status": "queued_locally",
            "detail": "Set RESEND_API_KEY in backend/.env to dispatch real emails via Resend.",
        }
        _email_dispatch_log.append(record)
        logger.info("[Email Local Mode] To=%s Subject=%s", to_email, subject)
        return record

    try:
        resp = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {settings.RESEND_API_KEY.strip()}",
                "Content-Type": "application/json",
            },
            json={
                "from": settings.EMAIL_FROM,
                "to": [to_email],
                "subject": subject,
                "html": html_body,
            },
            timeout=10.0,
        )
        if resp.status_code in (200, 201):
            data = resp.json()
            record = {
                "to": to_email,
                "subject": subject,
                "mode": "resend",
                "status": "sent",
                "id": data.get("id"),
            }
            _email_dispatch_log.append(record)
            return record
        record = {
            "to": to_email,
            "subject": subject,
            "mode": "resend",
            "status": "failed",
            "detail": resp.text,
        }
        _email_dispatch_log.append(record)
        return record
    except Exception as exc:
        record = {
            "to": to_email,
            "subject": subject,
            "mode": "resend",
            "status": "failed",
            "detail": str(exc),
        }
        _email_dispatch_log.append(record)
        return record


def send_license_receipt_email(
    to_email: str,
    buyer_name: str,
    organization: str,
    plan_name: str,
    license_key: str,
    amount_inr: float,
) -> dict:
    html = f"""
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;background:#0a1128;color:#f8fafc;padding:28px;border-radius:14px;border:1px solid #0284c7;">
      <h2 style="color:#facc15;margin-top:0;">CricPulse Pro Commercial License Activated</h2>
      <p>Hi <strong>{buyer_name}</strong>,</p>
      <p>Thank you for purchasing <strong>{plan_name}</strong> for <strong>{organization}</strong>.</p>
      <div style="background:#0f172a;padding:16px;border-radius:10px;border:1px solid #38bdf8;margin:18px 0;">
        <div style="font-size:12px;color:#94a3b8;text-transform:uppercase;">Official License Key</div>
        <div style="font-size:22px;font-weight:bold;color:#38bdf8;font-family:monospace;margin-top:4px;">{license_key}</div>
        <div style="font-size:13px;color:#cbd5e1;margin-top:6px;">Amount Paid: ₹{int(amount_inr):,}</div>
      </div>
      <p>Activate inside <strong>Super Admin → Subscription</strong> or download your deployment kit from the Seller Store.</p>
    </div>
    """
    return send_transactional_email(to_email, f"Your CricPulse Pro License Key: {license_key}", html)
