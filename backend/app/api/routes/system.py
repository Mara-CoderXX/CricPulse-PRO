from datetime import datetime, timezone
from pathlib import Path
import shutil
import socket
import sqlite3
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.config import get_settings
from app.core.database import engine, get_db
from app.models.auth import User
from app.models.system import SystemConfig
from app.schemas.schemas import IntegrationSettingsUpdate, TestEmailRequest
from app.services.email_service import (
    get_config_value,
    get_recent_email_logs,
    is_resend_configured,
    send_transactional_email,
)
from app.services.utils import log_audit

router = APIRouter(prefix="/system", tags=["System & Operations"])
settings = get_settings()


def _get_sqlite_db_path() -> Path:
    if not settings.DATABASE_URL.startswith("sqlite:///"):
        raise HTTPException(status_code=400, detail="File backup API only applies to SQLite installations; use pg_dump for PostgreSQL.")
    raw = settings.DATABASE_URL.replace("sqlite:///", "", 1)
    return Path(raw).resolve()


@router.get("/health")
def health_check(db: Session = Depends(get_db)):
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "database": "sqlite" if settings.DATABASE_URL.startswith("sqlite") else "postgresql",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/network-info")
def get_network_info():
    ips = []
    try:
        hostname = socket.gethostname()
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("10.255.255.255", 1))
            primary_ip = s.getsockname()[0]
            if primary_ip and not primary_ip.startswith("127."):
                ips.append(primary_ip)
        except Exception:
            pass
        finally:
            s.close()
    except Exception:
        hostname = "localhost"

    return {
        "hostname": hostname,
        "lan_ips": ips or ["127.0.0.1"],
        "backend_port": settings.PORT,
    }


@router.get("/backups")
def list_backups(
    current_user: User = Depends(require_roles("super_admin", "operator")),
):
    files = sorted(settings.BACKUP_DIR.glob("*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    return [
        {
            "filename": f.name,
            "size_bytes": f.stat().st_size,
            "created_at": datetime.fromtimestamp(f.stat().st_mtime, tz=timezone.utc).isoformat(),
        }
        for f in files
    ]


@router.post("/backups")
def create_backup(
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    db_path = _get_sqlite_db_path()
    if not db_path.exists():
        raise HTTPException(status_code=404, detail="SQLite database file not found")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_file = settings.BACKUP_DIR / f"auction_backup_{stamp}.db"

    # Use sqlite3 online backup API for transactional consistency even with WAL active
    src = sqlite3.connect(str(db_path))
    dst = sqlite3.connect(str(backup_file))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()

    log_audit(db, "system.backup_created", "backup", backup_file.name, user_id=current_user.id)
    db.commit()
    return {
        "filename": backup_file.name,
        "size_bytes": backup_file.stat().st_size,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/backups/{filename}/restore")
def restore_backup(
    filename: str,
    current_user: User = Depends(require_roles("super_admin")),
):
    if "/" in filename or "\\" in filename or not filename.endswith(".db"):
        raise HTTPException(status_code=400, detail="Invalid backup filename")
    backup_file = (settings.BACKUP_DIR / filename).resolve()
    if not backup_file.exists():
        raise HTTPException(status_code=404, detail="Backup file not found")

    db_path = _get_sqlite_db_path()
    # Safety snapshot before restoring
    pre_restore = settings.BACKUP_DIR / f"pre_restore_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.db"
    shutil.copy2(db_path, pre_restore)

    engine.dispose()
    src = sqlite3.connect(str(backup_file))
    dst = sqlite3.connect(str(db_path))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()

    return {"message": f"Database restored from {filename}", "safety_backup": pre_restore.name}


@router.get("/integrations")
def get_integrations_status(
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    rzp_id = get_config_value(db, "razorpay_key_id")
    rzp_secret = get_config_value(db, "razorpay_key_secret")
    return {
        "resend_configured": is_resend_configured(db),
        "email_from": get_config_value(db, "email_from", settings.EMAIL_FROM),
        "razorpay_configured": bool(rzp_id and rzp_secret),
        "razorpay_key_id_preview": f"{rzp_id[:10]}***" if rzp_id else "",
        "recent_emails": get_recent_email_logs(),
    }


@router.post("/integrations")
def update_integrations(
    payload: IntegrationSettingsUpdate,
    current_user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
):
    for k, v in payload.model_dump(exclude_unset=True).items():
        if v is None:
            continue
        cleaned = v.strip()
        row = db.query(SystemConfig).filter(SystemConfig.key == k).first()
        if not row:
            row = SystemConfig(key=k, value=cleaned)
            db.add(row)
        else:
            row.value = cleaned
    log_audit(db, "system.integrations_updated", "system_config", "integrations", user_id=current_user.id)
    db.commit()
    return get_integrations_status(current_user=current_user, db=db)


@router.post("/test-email")
def send_test_email(
    payload: TestEmailRequest,
    current_user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
):
    res = send_transactional_email(
        payload.to_email,
        "CricPulse Pro · Resend Integration Check",
        "<p>Your CricPulse Pro transactional email delivery via <strong>Resend</strong> is working.</p>",
        db=db,
    )
    return res
