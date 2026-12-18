import contextvars
from datetime import datetime, timezone
import json
import logging
from typing import Any, Dict

request_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")

SENSITIVE_KEYS = {
    "password",
    "hashed_password",
    "new_password",
    "secret",
    "secret_key",
    "jwt",
    "token",
    "access_token",
    "refresh_token",
    "reset_token",
    "api_key",
    "resend_api_key",
    "razorpay_key_secret",
    "stream_key",
    "rtmp_url",
    "authorization",
    "private_key",
    "mfa_secret",
}


def sanitize_log_data(data: Any) -> Any:
    """Recursively redact sensitive fields before logging or auditing."""
    if isinstance(data, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in data.items():
            kl = str(k).lower()
            if any(s in kl for s in SENSITIVE_KEYS):
                cleaned[k] = "[REDACTED]"
            else:
                cleaned[k] = sanitize_log_data(v)
        return cleaned
    if isinstance(data, list):
        return [sanitize_log_data(item) for item in data]
    if isinstance(data, str):
        if "rtmp://" in data.lower() or "rtmps://" in data.lower():
            # Strip stream keys after last slash
            prefix, _, _ = data.rpartition("/")
            return f"{prefix}/[REDACTED]" if prefix else "[REDACTED_RTMP]"
    return data


class StructuredJsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "request_id": request_id_ctx.get("-"),
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(level: int = logging.INFO) -> None:
    root = logging.getLogger("cricpulse")
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(StructuredJsonFormatter())
        root.addHandler(handler)
    root.setLevel(level)
