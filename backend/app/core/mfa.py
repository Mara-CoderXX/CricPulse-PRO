import base64
import hashlib
import hmac
import io
import secrets
import struct
import time
from typing import List, Tuple
from urllib.parse import quote
import qrcode


def generate_totp_secret() -> str:
    """Generate a 160-bit Base32-encoded TOTP secret."""
    raw = secrets.token_bytes(20)
    return base64.b32encode(raw).decode("ascii").rstrip("=")


def build_totp_uri(secret: str, account_name: str, issuer: str = "CricPulse Seller Control") -> str:
    label = quote(f"{issuer}:{account_name}")
    iss = quote(issuer)
    return f"otpauth://totp/{label}?secret={secret}&issuer={iss}&algorithm=SHA1&digits=6&period=30"


def build_totp_qr_data_uri(otpauth_uri: str) -> str:
    """Render an in-memory PNG data URI for authenticator QR scanning."""
    qr = qrcode.QRCode(version=None, box_size=5, border=2)
    qr.add_data(otpauth_uri)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _totp_at(secret: str, counter: int) -> str:
    padded = secret.upper() + "=" * ((8 - len(secret) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{code_int % 1_000_000:06d}"


def generate_totp_code(secret: str, timestamp: float | None = None) -> str:
    ts = int(timestamp if timestamp is not None else time.time())
    return _totp_at(secret, ts // 30)


def verify_totp_code(secret: str, code: str, window: int = 1, timestamp: float | None = None) -> bool:
    cleaned = (code or "").strip().replace(" ", "")
    if not cleaned.isdigit() or len(cleaned) != 6:
        return False
    ts = int(timestamp if timestamp is not None else time.time())
    current_counter = ts // 30
    for delta in range(-window, window + 1):
        expected = _totp_at(secret, current_counter + delta)
        if hmac.compare_digest(expected, cleaned):
            return True
    return False


def generate_recovery_codes(count: int = 8) -> Tuple[List[str], List[str]]:
    """Return (plaintext_codes, sha256_hashes)."""
    plain: List[str] = []
    hashes: List[str] = []
    for _ in range(count):
        code = f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
        plain.append(code)
        hashes.append(hashlib.sha256(code.encode("utf-8")).hexdigest())
    return plain, hashes


def verify_and_consume_recovery_code(code: str, stored_hashes: List[str]) -> Tuple[bool, List[str]]:
    cleaned = (code or "").strip().upper()
    candidate_hash = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()
    remaining: List[str] = []
    matched = False
    for h in stored_hashes or []:
        if not matched and hmac.compare_digest(h, candidate_hash):
            matched = True
            continue
        remaining.append(h)
    return matched, remaining
