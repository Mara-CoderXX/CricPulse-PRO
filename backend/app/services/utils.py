from decimal import Decimal, ROUND_HALF_UP
import io
from pathlib import Path
from typing import Any, Dict, List, Optional
import uuid
from PIL import Image
import qrcode
from fastapi import HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging_config import sanitize_log_data
from app.models.system import AuditLog, Notification

settings = get_settings()

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_DOC_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".pdf"}

IMAGE_FORMAT_TO_EXT = {
    "PNG": ".png",
    "JPEG": ".jpg",
    "WEBP": ".webp",
}

ALLOWED_MIME_TYPES = {
    ".png": {"image/png"},
    ".jpg": {"image/jpeg", "image/jpg"},
    ".jpeg": {"image/jpeg", "image/jpg"},
    ".webp": {"image/webp"},
    ".pdf": {"application/pdf"},
}

TWO_DP = Decimal("0.01")


def to_decimal(val: Any, default: str = "0.00") -> Decimal:
    if val is None:
        return Decimal(default)
    if isinstance(val, Decimal):
        return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)
    return Decimal(str(val)).quantize(TWO_DP, rounding=ROUND_HALF_UP)


def sanitize_csv_cell(value: Any) -> str:
    s = "" if value is None else str(value)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def generate_qr_code(data: str, filename_prefix: str) -> str:
    """Generate a high-contrast QR code PNG locally and return its served URL path."""
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(data)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0A1128", back_color="#FFFFFF")
    filename = f"{filename_prefix}_{uuid.uuid4().hex[:8]}.png"
    target = settings.UPLOAD_DIR / "qrcodes" / filename
    img.save(str(target))
    return f"/uploads/qrcodes/{filename}"


async def read_upload_bounded(file: UploadFile, max_bytes: int) -> bytes:
    """Stream upload in 64KB chunks and abort immediately if size exceeds max_bytes."""
    chunks: list[bytes] = []
    total = 0
    chunk_size = 64 * 1024
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File exceeds {max_bytes // (1024 * 1024) or 1}MB upload limit",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _validate_and_sanitize_file_content(content: bytes, ext: str, content_type: Optional[str], allow_pdf: bool) -> tuple[bytes, str]:
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    # Reject executable headers (ELF, PE/MZ, Mach-O, script shebangs, HTML/SVG XSS)
    lower_head = content[:256].lstrip().lower()
    if (
        content.startswith(b"MZ")
        or content.startswith(b"\x7fELF")
        or content.startswith(b"\xfe\xed\xfa")
        or content.startswith(b"\xcf\xfa\xed\xfe")
        or lower_head.startswith((b"<svg", b"<!doctype", b"<html", b"<script", b"#!"))
    ):
        raise HTTPException(status_code=400, detail="Executable or active content files are forbidden")

    if ext == ".pdf":
        if not allow_pdf:
            raise HTTPException(status_code=400, detail="PDF uploads are not allowed for this field")
        if not content.startswith(b"%PDF-"):
            raise HTTPException(status_code=400, detail="Invalid PDF file signature")
        if content_type and content_type not in ALLOWED_MIME_TYPES[".pdf"] and content_type != "application/octet-stream":
            raise HTTPException(status_code=400, detail="Invalid MIME type for PDF")
        return content, ".pdf"

    # Validate image with Pillow and re-encode cleanly to strip EXIF/embedded payloads
    try:
        with Image.open(io.BytesIO(content)) as img:
            img.verify()
        with Image.open(io.BytesIO(content)) as img2:
            fmt = (img2.format or "").upper()
            if fmt not in IMAGE_FORMAT_TO_EXT:
                raise HTTPException(status_code=400, detail="Unsupported image format")
            canonical_ext = IMAGE_FORMAT_TO_EXT[fmt]
            if content_type and content_type != "application/octet-stream":
                expected_mimes = ALLOWED_MIME_TYPES.get(canonical_ext, set())
                if content_type.lower() not in expected_mimes:
                    raise HTTPException(status_code=400, detail="Image MIME type does not match file content")
            out_buf = io.BytesIO()
            if fmt == "JPEG" and img2.mode not in ("RGB", "L"):
                img2 = img2.convert("RGB")
            img2.save(out_buf, format=fmt)
            return out_buf.getvalue(), canonical_ext
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file")


async def save_uploaded_file(file: UploadFile, subfolder: str, allow_pdf: bool = False) -> str:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing file name")
    # Strip any path segments safely
    clean_name = Path(file.filename).name
    ext = Path(clean_name).suffix.lower()
    allowed = ALLOWED_DOC_EXTS if allow_pdf else ALLOWED_IMAGE_EXTS
    if ext not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(allowed))}",
        )
    if subfolder not in {"logos", "players", "docs"}:
        raise HTTPException(status_code=400, detail="Invalid upload destination")

    raw_content = await read_upload_bounded(file, settings.MAX_UPLOAD_SIZE_BYTES)
    clean_bytes, canonical_ext = _validate_and_sanitize_file_content(
        raw_content,
        ext,
        file.content_type,
        allow_pdf=allow_pdf,
    )

    safe_name = f"{uuid.uuid4().hex}{canonical_ext}"
    dest_dir = (settings.UPLOAD_DIR / subfolder).resolve()
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_path = (dest_dir / safe_name).resolve()
    if not dest_path.is_relative_to(dest_dir):
        raise HTTPException(status_code=400, detail="Invalid file path")
    dest_path.write_bytes(clean_bytes)
    return f"/uploads/{subfolder}/{safe_name}"


def log_audit(
    db: Session,
    action: str,
    entity_type: str,
    entity_id: Optional[Any] = None,
    user_id: Optional[int] = None,
    tournament_id: Optional[int] = None,
    details: Optional[Dict[str, Any]] = None,
    ip_address: Optional[str] = None,
    organisation_id: Optional[int] = None,
) -> AuditLog:
    sanitized_details = sanitize_log_data(details or {})
    entry = AuditLog(
        organisation_id=organisation_id,
        user_id=user_id,
        tournament_id=tournament_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        details_json=sanitized_details if isinstance(sanitized_details, dict) else {},
        ip_address=ip_address,
    )
    db.add(entry)
    return entry


def create_notification(
    db: Session,
    user_id: int,
    title: str,
    message: str,
    category: str = "info",
    tournament_id: Optional[int] = None,
    link: Optional[str] = None,
) -> Notification:
    notif = Notification(
        user_id=user_id,
        tournament_id=tournament_id,
        title=title,
        message=message,
        category=category,
        link=link,
    )
    db.add(notif)
    return notif


def compute_bid_increment(
    current_bid: Decimal | float,
    tiers: Optional[List[Dict[str, Any]]],
    fallback: Decimal | float = Decimal("50000"),
) -> Decimal:
    curr = to_decimal(current_bid)
    fb = to_decimal(fallback)
    if not tiers:
        return fb
    for tier in tiers:
        up_to = tier.get("up_to")
        inc = to_decimal(tier.get("increment", fb))
        if up_to is None or curr < to_decimal(up_to):
            return inc
    return fb
