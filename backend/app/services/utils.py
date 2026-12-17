from pathlib import Path
from typing import Any, Dict, List, Optional
import uuid
import qrcode
from fastapi import HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.system import AuditLog, Notification

settings = get_settings()

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_DOC_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".pdf"}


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


async def save_uploaded_file(file: UploadFile, subfolder: str, allow_pdf: bool = False) -> str:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing file name")
    ext = Path(file.filename).suffix.lower()
    allowed = ALLOWED_DOC_EXTS if allow_pdf else ALLOWED_IMAGE_EXTS
    if ext not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(allowed))}",
        )
    content = await file.read()
    if len(content) > settings.MAX_UPLOAD_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File exceeds 5MB upload limit",
        )
    safe_name = f"{uuid.uuid4().hex}{ext}"
    dest_dir = settings.UPLOAD_DIR / subfolder
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_path = dest_dir / safe_name
    dest_path.write_bytes(content)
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
) -> AuditLog:
    entry = AuditLog(
        user_id=user_id,
        tournament_id=tournament_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        details_json=details or {},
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


def compute_bid_increment(current_bid: float, tiers: Optional[List[Dict[str, Any]]], fallback: float = 50000) -> float:
    if not tiers:
        return float(fallback)
    for tier in tiers:
        up_to = tier.get("up_to")
        inc = float(tier.get("increment", fallback))
        if up_to is None or current_bid < float(up_to):
            return inc
    return float(fallback)
