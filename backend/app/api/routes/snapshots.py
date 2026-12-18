from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, require_roles
from app.api.routes.seller import _log_seller_audit, _verify_seller_reauth, get_current_seller
from app.core.database import get_db
from app.core.security import verify_password
from app.models.auth import User
from app.models.seller import SellerAdmin
from app.models.snapshot import ConfigurationSnapshot
from app.services.entitlements import get_current_organisation
from app.services.snapshot_service import (
    apply_customer_snapshot_restore,
    apply_platform_snapshot_restore,
    build_customer_snapshot_payload,
    build_platform_snapshot_payload,
    compute_snapshot_diff,
    scrub_secrets,
    summarize_snapshot_diff,
    validate_snapshot_payload,
)
from app.services.utils import log_audit

customer_router = APIRouter(prefix="/snapshots", tags=["Customer Configuration Snapshots"])
seller_router = APIRouter(prefix="/api/seller/snapshots", tags=["Seller Platform Snapshots"])


class SnapshotCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    description: Optional[str] = Field(None, max_length=1000)


class CustomerRestoreRequest(BaseModel):
    password: str = Field(..., min_length=4, max_length=128)
    confirm: bool = True


class SellerRestoreRequest(BaseModel):
    password: str = Field(..., min_length=4, max_length=128)
    totp_code: Optional[str] = None
    confirm: bool = True


class SnapshotImportRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    description: Optional[str] = None
    data_json: Dict[str, Any]


def _serialize_snapshot(s: ConfigurationSnapshot, include_data: bool = False) -> dict:
    out = {
        "snapshot_uid": s.snapshot_uid,
        "scope": s.scope,
        "organisation_id": s.organisation_id,
        "name": s.name,
        "description": s.description,
        "config_version": s.config_version,
        "schema_version": s.schema_version,
        "change_summary": s.change_summary,
        "is_auto_pre_restore": s.is_auto_pre_restore,
        "created_by_label": s.created_by_label,
        "created_at": s.created_at.isoformat(),
    }
    if include_data:
        out["data_json"] = s.data_json
    return out


# ======================== CUSTOMER SNAPSHOTS ========================
@customer_router.get("")
def list_customer_snapshots(
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    rows = (
        db.query(ConfigurationSnapshot)
        .filter(ConfigurationSnapshot.scope == "customer", ConfigurationSnapshot.organisation_id == org.id)
        .order_by(ConfigurationSnapshot.id.desc())
        .limit(100)
        .all()
    )
    return [_serialize_snapshot(r) for r in rows]


@customer_router.post("", status_code=201)
def create_customer_snapshot(
    payload: SnapshotCreateRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    data = build_customer_snapshot_payload(db, org.id)

    prev = (
        db.query(ConfigurationSnapshot)
        .filter(ConfigurationSnapshot.scope == "customer", ConfigurationSnapshot.organisation_id == org.id)
        .order_by(ConfigurationSnapshot.id.desc())
        .first()
    )
    version = (prev.config_version + 1) if prev else 1
    diffs = compute_snapshot_diff(prev.data_json, data) if prev else []

    snap = ConfigurationSnapshot(
        snapshot_uid=str(uuid.uuid4()),
        scope="customer",
        organisation_id=org.id,
        name=payload.name.strip(),
        description=payload.description,
        config_version=version,
        schema_version="1.0",
        data_json=data,
        change_summary=summarize_snapshot_diff(diffs) if prev else "Initial customer configuration snapshot",
        is_auto_pre_restore=False,
        created_by_user_id=current_user.id,
        created_by_label=current_user.username,
    )
    db.add(snap)
    log_audit(
        db,
        action="snapshot.created",
        entity_type="configuration_snapshot",
        entity_id=snap.snapshot_uid,
        user_id=current_user.id,
        details={"name": snap.name, "version": version},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    db.refresh(snap)
    return _serialize_snapshot(snap, include_data=True)


@customer_router.get("/{snapshot_uid}")
def get_customer_snapshot_detail(
    snapshot_uid: str,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    snap = (
        db.query(ConfigurationSnapshot)
        .filter(
            ConfigurationSnapshot.snapshot_uid == snapshot_uid,
            ConfigurationSnapshot.scope == "customer",
            ConfigurationSnapshot.organisation_id == org.id,
        )
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return _serialize_snapshot(snap, include_data=True)


@customer_router.get("/{snapshot_uid}/compare/{other_uid}")
def compare_customer_snapshots(
    snapshot_uid: str,
    other_uid: str,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    left = (
        db.query(ConfigurationSnapshot)
        .filter(
            ConfigurationSnapshot.snapshot_uid == snapshot_uid,
            ConfigurationSnapshot.scope == "customer",
            ConfigurationSnapshot.organisation_id == org.id,
        )
        .first()
    )
    if not left:
        raise HTTPException(status_code=404, detail="Left snapshot not found")

    if other_uid == "live":
        right_data = build_customer_snapshot_payload(db, org.id)
        right_label = "Current Live Configuration"
    else:
        right = (
            db.query(ConfigurationSnapshot)
            .filter(
                ConfigurationSnapshot.snapshot_uid == other_uid,
                ConfigurationSnapshot.scope == "customer",
                ConfigurationSnapshot.organisation_id == org.id,
            )
            .first()
        )
        if not right:
            raise HTTPException(status_code=404, detail="Comparison snapshot not found")
        right_data = right.data_json
        right_label = right.name

    diffs = compute_snapshot_diff(left.data_json, right_data)
    return {
        "left": _serialize_snapshot(left),
        "right_label": right_label,
        "summary": summarize_snapshot_diff(diffs),
        "diffs": diffs,
    }


@customer_router.get("/{snapshot_uid}/preview-restore")
def preview_customer_restore(
    snapshot_uid: str,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    snap = (
        db.query(ConfigurationSnapshot)
        .filter(
            ConfigurationSnapshot.snapshot_uid == snapshot_uid,
            ConfigurationSnapshot.scope == "customer",
            ConfigurationSnapshot.organisation_id == org.id,
        )
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    current_data = build_customer_snapshot_payload(db, org.id)
    diffs = compute_snapshot_diff(current_data, snap.data_json)
    return {
        "snapshot": _serialize_snapshot(snap),
        "summary": summarize_snapshot_diff(diffs),
        "diffs": diffs,
        "impact_notice": (
            "Restoring this Configuration Snapshot updates organisation profile, settings, and tournament rules only. "
            "Your seller-controlled edition, subscription status, commercial limits, ownership, and match/bid data are strictly preserved. "
            "This is NOT a full database backup."
        ),
    }


@customer_router.post("/{snapshot_uid}/restore")
def restore_customer_snapshot(
    snapshot_uid: str,
    payload: CustomerRestoreRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation required to restore snapshot")
    if not verify_password(payload.password, current_user.hashed_password):
        raise HTTPException(status_code=403, detail="Password verification required to restore configuration snapshot")

    org = get_current_organisation(request, current_user, db)
    snap = (
        db.query(ConfigurationSnapshot)
        .filter(
            ConfigurationSnapshot.snapshot_uid == snapshot_uid,
            ConfigurationSnapshot.scope == "customer",
            ConfigurationSnapshot.organisation_id == org.id,
        )
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")

    pre_restore, diffs = apply_customer_snapshot_restore(db, org.id, snap, current_user.id, current_user.username)
    log_audit(
        db,
        action="snapshot.restored",
        entity_type="configuration_snapshot",
        entity_id=snap.snapshot_uid,
        user_id=current_user.id,
        details={"pre_restore_snapshot_uid": pre_restore.snapshot_uid, "changes_count": len(diffs)},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    return {
        "restored": True,
        "snapshot_uid": snap.snapshot_uid,
        "pre_restore_snapshot_uid": pre_restore.snapshot_uid,
        "changes_applied": len(diffs),
        "summary": summarize_snapshot_diff(diffs),
    }


@customer_router.get("/{snapshot_uid}/export")
def export_customer_snapshot(
    snapshot_uid: str,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    snap = (
        db.query(ConfigurationSnapshot)
        .filter(
            ConfigurationSnapshot.snapshot_uid == snapshot_uid,
            ConfigurationSnapshot.scope == "customer",
            ConfigurationSnapshot.organisation_id == org.id,
        )
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return {
        "snapshot_uid": snap.snapshot_uid,
        "scope": "customer",
        "name": snap.name,
        "description": snap.description,
        "schema_version": snap.schema_version,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "data_json": scrub_secrets(snap.data_json),
    }


@customer_router.post("/import", status_code=201)
def import_customer_snapshot(
    payload: SnapshotImportRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    validate_snapshot_payload("customer", payload.data_json)
    cleaned_data = scrub_secrets(payload.data_json)
    snap = ConfigurationSnapshot(
        snapshot_uid=str(uuid.uuid4()),
        scope="customer",
        organisation_id=org.id,
        name=payload.name.strip(),
        description=payload.description or "Imported configuration snapshot",
        config_version=1,
        schema_version=str(cleaned_data.get("schema_version", "1.0")),
        data_json=cleaned_data,
        change_summary="Imported snapshot (preview before restoring)",
        is_auto_pre_restore=False,
        created_by_user_id=current_user.id,
        created_by_label=current_user.username,
    )
    db.add(snap)
    log_audit(
        db,
        action="snapshot.imported",
        entity_type="configuration_snapshot",
        entity_id=snap.snapshot_uid,
        user_id=current_user.id,
        details={"name": snap.name},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    db.refresh(snap)
    return _serialize_snapshot(snap)


@customer_router.delete("/{snapshot_uid}")
def delete_customer_snapshot(
    snapshot_uid: str,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    snap = (
        db.query(ConfigurationSnapshot)
        .filter(
            ConfigurationSnapshot.snapshot_uid == snapshot_uid,
            ConfigurationSnapshot.scope == "customer",
            ConfigurationSnapshot.organisation_id == org.id,
        )
        .first()
    )
    if not snap:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    created = snap.created_at.replace(tzinfo=timezone.utc) if snap.created_at.tzinfo is None else snap.created_at
    if snap.is_auto_pre_restore and created > datetime.now(timezone.utc) - timedelta(hours=24):
        raise HTTPException(status_code=400, detail="Automatic pre-restore safety snapshots cannot be deleted within 24 hours")

    db.delete(snap)
    log_audit(
        db,
        action="snapshot.deleted",
        entity_type="configuration_snapshot",
        entity_id=snapshot_uid,
        user_id=current_user.id,
        details={"name": snap.name},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    return {"deleted": True, "snapshot_uid": snapshot_uid}


# ======================== PLATFORM SNAPSHOTS (SELLER ONLY) ========================
@seller_router.get("")
def list_platform_snapshots(seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    rows = (
        db.query(ConfigurationSnapshot)
        .filter(ConfigurationSnapshot.scope == "platform")
        .order_by(ConfigurationSnapshot.id.desc())
        .limit(100)
        .all()
    )
    return [_serialize_snapshot(r) for r in rows]


@seller_router.post("", status_code=201)
def create_platform_snapshot(
    payload: SnapshotCreateRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    data = build_platform_snapshot_payload(db)
    prev = (
        db.query(ConfigurationSnapshot)
        .filter(ConfigurationSnapshot.scope == "platform")
        .order_by(ConfigurationSnapshot.id.desc())
        .first()
    )
    version = (prev.config_version + 1) if prev else 1
    diffs = compute_snapshot_diff(prev.data_json, data) if prev else []

    snap = ConfigurationSnapshot(
        snapshot_uid=str(uuid.uuid4()),
        scope="platform",
        organisation_id=None,
        name=payload.name.strip(),
        description=payload.description,
        config_version=version,
        schema_version="1.0",
        data_json=data,
        change_summary=summarize_snapshot_diff(diffs) if prev else "Initial platform configuration snapshot",
        is_auto_pre_restore=False,
        created_by_seller_id=seller.id,
        created_by_label=seller.username,
    )
    db.add(snap)
    _log_seller_audit(db, seller.id, "seller.snapshot_created", "configuration_snapshot", snap.snapshot_uid, metadata={"name": snap.name}, ip_address=get_client_ip(request))
    db.commit()
    db.refresh(snap)
    return _serialize_snapshot(snap, include_data=True)


@seller_router.get("/{snapshot_uid}/preview-restore")
def preview_platform_restore(snapshot_uid: str, seller: SellerAdmin = Depends(get_current_seller), db: Session = Depends(get_db)):
    snap = db.query(ConfigurationSnapshot).filter(ConfigurationSnapshot.snapshot_uid == snapshot_uid, ConfigurationSnapshot.scope == "platform").first()
    if not snap:
        raise HTTPException(status_code=404, detail="Platform snapshot not found")
    diffs = compute_snapshot_diff(build_platform_snapshot_payload(db), snap.data_json)
    return {"snapshot": _serialize_snapshot(snap), "summary": summarize_snapshot_diff(diffs), "diffs": diffs}


@seller_router.post("/{snapshot_uid}/restore")
def restore_platform_snapshot(
    snapshot_uid: str,
    payload: SellerRestoreRequest,
    request: Request,
    seller: SellerAdmin = Depends(get_current_seller),
    db: Session = Depends(get_db),
):
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="Confirmation required")
    _verify_seller_reauth(seller, payload.password, payload.totp_code)

    snap = db.query(ConfigurationSnapshot).filter(ConfigurationSnapshot.snapshot_uid == snapshot_uid, ConfigurationSnapshot.scope == "platform").first()
    if not snap:
        raise HTTPException(status_code=404, detail="Platform snapshot not found")

    pre_restore, diffs = apply_platform_snapshot_restore(db, snap, seller.id, seller.username)
    _log_seller_audit(
        db,
        seller.id,
        "seller.snapshot_restored",
        "configuration_snapshot",
        snap.snapshot_uid,
        metadata={"pre_restore_uid": pre_restore.snapshot_uid, "changes": len(diffs)},
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"restored": True, "snapshot_uid": snap.snapshot_uid, "pre_restore_snapshot_uid": pre_restore.snapshot_uid, "changes_applied": len(diffs)}
