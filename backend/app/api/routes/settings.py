from datetime import timedelta
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
import jwt
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, require_roles
from app.core.database import get_db
from app.core.logging_config import sanitize_log_data
from app.core.rate_limit import rate_limiter
from app.core.security import create_access_token, decode_token, verify_password
from app.models.auth import User
from app.models.snapshot import ConfigurationSnapshot
from app.models.tenant import Organisation, OrganisationSetting, UserPreference
from app.models.tournament import Tournament
from app.services.entitlements import evaluate_organisation_entitlements, get_current_organisation
from app.services.snapshot_service import build_customer_snapshot_payload, summarize_snapshot_diff
from app.services.utils import log_audit
import uuid

router = APIRouter(prefix="/settings", tags=["Customer Settings & Modes"])

VALID_MODES = {"simple", "advanced", "professional"}
FORBIDDEN_CONFIG_KEYS = {"password", "hashed_password", "secret", "jwt_secret", "token", "api_key", "private_key", "factory_pin_hash"}


class InterfaceModeRequest(BaseModel):
    interface_mode: str = Field(..., pattern="^(simple|advanced|professional)$")
    set_as_org_default: bool = False


class BasicSettingsUpdate(BaseModel):
    org_name: Optional[str] = Field(None, min_length=2, max_length=200)
    org_type: Optional[str] = None
    location: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    logo_url: Optional[str] = None
    language: Optional[str] = None
    timezone: Optional[str] = None
    theme: Optional[str] = None
    notifications: Optional[Dict[str, Any]] = None
    team_preferences: Optional[Dict[str, Any]] = None
    player_preferences: Optional[Dict[str, Any]] = None
    basic_scoring: Optional[Dict[str, Any]] = None


class AdvancedSettingsUpdate(BaseModel):
    auction_rules: Optional[Dict[str, Any]] = None
    commentary_config: Optional[Dict[str, Any]] = None
    role_preferences: Optional[Dict[str, Any]] = None
    integration_settings: Optional[Dict[str, Any]] = None
    broadcast_settings: Optional[Dict[str, Any]] = None
    export_preferences: Optional[Dict[str, Any]] = None


class FactoryUnlockRequest(BaseModel):
    password: str = Field(..., min_length=4, max_length=128)


class FactoryConfigUpdateRequest(BaseModel):
    password: Optional[str] = None
    config: Dict[str, Any]


class FactoryResetRequest(BaseModel):
    password: str = Field(..., min_length=4, max_length=128)
    confirm_phrase: str


def _ensure_no_secret_keys(data: Any, path: str = "") -> None:
    if isinstance(data, dict):
        for k, v in data.items():
            kl = str(k).lower()
            if any(bad in kl for bad in FORBIDDEN_CONFIG_KEYS):
                raise HTTPException(status_code=400, detail=f"Secret or credential fields cannot be stored in settings ({path}{k})")
            _ensure_no_secret_keys(v, f"{path}{k}.")
    elif isinstance(data, list):
        for item in data:
            _ensure_no_secret_keys(item, path)


def _get_or_create_org_settings(db: Session, org: Organisation) -> OrganisationSetting:
    row = db.query(OrganisationSetting).filter(OrganisationSetting.organisation_id == org.id).first()
    if not row:
        row = OrganisationSetting(organisation_id=org.id, interface_mode=org.default_interface_mode or "simple")
        db.add(row)
        db.flush()
    return row


def _get_or_create_user_pref(db: Session, user: User) -> UserPreference:
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    if not pref:
        pref = UserPreference(user_id=user.id)
        db.add(pref)
        db.flush()
    return pref


def _verify_factory_auth(
    current_user: User,
    password: Optional[str] = None,
    factory_token: Optional[str] = None,
) -> None:
    if factory_token:
        try:
            decoded = decode_token(factory_token, expected_audience="customer_factory")
            if int(decoded["sub"]) == current_user.id:
                return
        except (jwt.InvalidTokenError, KeyError, ValueError):
            pass
    if password and verify_password(password, current_user.hashed_password):
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Recent password re-authentication required for Customer Factory Settings",
    )


@router.get("")
def get_customer_settings(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    org_settings = _get_or_create_org_settings(db, org)
    pref = _get_or_create_user_pref(db, current_user)
    entitlements = evaluate_organisation_entitlements(db, org.id)
    effective_mode = pref.interface_mode or org.default_interface_mode or "simple"
    db.commit()

    return {
        "organisation": {
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "org_type": org.org_type,
            "location": org.location,
            "contact_email": org.contact_email,
            "contact_phone": org.contact_phone,
            "logo_url": org.logo_url,
            "default_interface_mode": org.default_interface_mode,
            "onboarding_completed": org.onboarding_completed,
        },
        "effective_interface_mode": effective_mode,
        "user_preference": {
            "interface_mode": pref.interface_mode,
            "theme": pref.theme,
            "locale": pref.locale,
            "timezone": pref.timezone,
            "notifications": pref.notifications_json or {},
        },
        "basic_settings": org_settings.basic_settings_json or {},
        "advanced_settings": org_settings.advanced_settings_json or {},
        "branding": org_settings.branding_json or {},
        "entitlements": entitlements,
    }


@router.put("/interface-mode")
def update_interface_mode(
    payload: InterfaceModeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.interface_mode not in VALID_MODES:
        raise HTTPException(status_code=400, detail="Invalid interface mode")

    org = get_current_organisation(request, current_user, db)
    pref = _get_or_create_user_pref(db, current_user)
    pref.interface_mode = payload.interface_mode

    if payload.set_as_org_default:
        role_name = current_user.role.name if current_user.role else ""
        if role_name not in {"super_admin", "org_admin", "tournament_admin", "operator"}:
            raise HTTPException(status_code=403, detail="Only organisation administrators can change the organisation default mode")
        org.default_interface_mode = payload.interface_mode
        org_settings = _get_or_create_org_settings(db, org)
        org_settings.interface_mode = payload.interface_mode

    log_audit(
        db,
        action="settings.interface_mode_updated",
        entity_type="organisation",
        entity_id=org.id,
        user_id=current_user.id,
        details={"interface_mode": payload.interface_mode, "set_as_org_default": payload.set_as_org_default},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    return {
        "effective_interface_mode": payload.interface_mode,
        "org_default_interface_mode": org.default_interface_mode,
        "set_as_org_default": payload.set_as_org_default,
    }


@router.put("/basic")
def update_basic_settings(
    payload: BasicSettingsUpdate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    org_settings = _get_or_create_org_settings(db, org)
    pref = _get_or_create_user_pref(db, current_user)

    if payload.org_name is not None:
        org.name = payload.org_name.strip()
    if payload.org_type is not None:
        org.org_type = payload.org_type.strip()
    if payload.location is not None:
        org.location = payload.location.strip()
    if payload.contact_email is not None:
        org.contact_email = payload.contact_email.strip().lower()
    if payload.contact_phone is not None:
        org.contact_phone = payload.contact_phone.strip()
    if payload.logo_url is not None:
        org.logo_url = payload.logo_url.strip()

    if payload.language is not None:
        pref.locale = payload.language
    if payload.timezone is not None:
        pref.timezone = payload.timezone
    if payload.theme is not None:
        pref.theme = payload.theme
    if payload.notifications is not None:
        pref.notifications_json = payload.notifications

    basic = dict(org_settings.basic_settings_json or {})
    for field in ("language", "timezone", "theme", "notifications", "team_preferences", "player_preferences", "basic_scoring"):
        val = getattr(payload, field)
        if val is not None:
            _ensure_no_secret_keys(val)
            basic[field] = val
    org_settings.basic_settings_json = basic

    log_audit(
        db,
        action="settings.basic_updated",
        entity_type="organisation",
        entity_id=org.id,
        user_id=current_user.id,
        details={"updated_fields": [k for k in basic.keys()]},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    return {"message": "Basic settings saved", "basic_settings": org_settings.basic_settings_json}


@router.put("/advanced")
def update_advanced_settings(
    payload: AdvancedSettingsUpdate,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    org_settings = _get_or_create_org_settings(db, org)
    entitlements = evaluate_organisation_entitlements(db, org.id)
    enabled = set(entitlements.get("enabled_features", []))

    if payload.commentary_config is not None and "commentary" not in enabled:
        raise HTTPException(status_code=403, detail="Commentary configuration requires the Commentary feature module.")
    if payload.broadcast_settings is not None and "broadcast_studio" not in enabled:
        raise HTTPException(status_code=403, detail="Broadcast settings require the Broadcast Studio feature module.")
    if payload.integration_settings is not None and "api_integrations" not in enabled:
        raise HTTPException(status_code=403, detail="External integration settings require the API & Integrations feature module.")

    adv = dict(org_settings.advanced_settings_json or {})
    for field in ("auction_rules", "commentary_config", "role_preferences", "integration_settings", "broadcast_settings", "export_preferences"):
        val = getattr(payload, field)
        if val is not None:
            _ensure_no_secret_keys(val)
            adv[field] = val
    org_settings.advanced_settings_json = adv

    log_audit(
        db,
        action="settings.advanced_updated",
        entity_type="organisation",
        entity_id=org.id,
        user_id=current_user.id,
        details={"sections": [k for k in adv.keys()]},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    return {"message": "Advanced settings saved", "advanced_settings": org_settings.advanced_settings_json}


# --- C. Customer Factory Settings (Strict Auth + Audit + Non-Commercial Boundary) ---
@router.post("/factory/unlock")
def unlock_customer_factory_settings(
    payload: FactoryUnlockRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    ip = get_client_ip(request)
    rate_limiter.check(f"factory_unlock:{current_user.id}:{ip}", 5, 60)

    org = get_current_organisation(request, current_user, db)
    if not verify_password(payload.password, current_user.hashed_password):
        log_audit(
            db,
            action="factory.unlock_failed",
            entity_type="organisation",
            entity_id=org.id,
            user_id=current_user.id,
            details={"reason": "invalid_password"},
            ip_address=ip,
            organisation_id=org.id,
        )
        db.commit()
        raise HTTPException(status_code=403, detail="Invalid administrator password")

    factory_token, _, expires_at = create_access_token(
        current_user.id,
        current_user.role.name if current_user.role else "org_admin",
        ["factory:*"],
        expires_delta=timedelta(minutes=10),
        audience="customer_factory",
    )
    log_audit(
        db,
        action="factory.unlocked",
        entity_type="organisation",
        entity_id=org.id,
        user_id=current_user.id,
        details={},
        ip_address=ip,
        organisation_id=org.id,
    )
    db.commit()
    return {"factory_token": factory_token, "expires_at": expires_at.isoformat()}


@router.get("/factory/diagnostics")
def customer_factory_diagnostics(
    request: Request,
    x_factory_token: Optional[str] = Header(default=None),
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    _verify_factory_auth(current_user, factory_token=x_factory_token)
    org = get_current_organisation(request, current_user, db)
    org_settings = _get_or_create_org_settings(db, org)
    entitlements = evaluate_organisation_entitlements(db, org.id)
    tournament_count = db.query(Tournament).filter(Tournament.organisation_id == org.id).count()

    return {
        "organisation_id": org.id,
        "organisation_name": org.name,
        "edition_code": entitlements["edition"]["code"] if entitlements.get("edition") else None,
        "subscription_status": entitlements["subscription_status"],
        "tournaments_count": tournament_count,
        "usage": entitlements["usage"],
        "limits": entitlements["limits"],
        "enabled_features_count": len(entitlements.get("enabled_features", [])),
        "factory_config": org_settings.factory_config_json or {},
        "schema_version": "1.0",
    }


@router.put("/factory/config")
def update_customer_factory_config(
    payload: FactoryConfigUpdateRequest,
    request: Request,
    x_factory_token: Optional[str] = Header(default=None),
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    rate_limiter.check(f"factory_mut:{current_user.id}", 10, 60)
    _verify_factory_auth(current_user, password=payload.password, factory_token=x_factory_token)
    _ensure_no_secret_keys(payload.config)

    org = get_current_organisation(request, current_user, db)
    org_settings = _get_or_create_org_settings(db, org)
    merged = dict(org_settings.factory_config_json or {})
    merged.update(payload.config)
    org_settings.factory_config_json = merged

    log_audit(
        db,
        action="factory.config_updated",
        entity_type="organisation",
        entity_id=org.id,
        user_id=current_user.id,
        details=sanitize_log_data({"keys": list(payload.config.keys())}),
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    return {"message": "Customer factory configuration updated", "factory_config": org_settings.factory_config_json}


@router.post("/factory/reset-config")
def reset_customer_factory_config(
    payload: FactoryResetRequest,
    request: Request,
    x_factory_token: Optional[str] = Header(default=None),
    current_user: User = Depends(require_roles("super_admin", "org_admin")),
    db: Session = Depends(get_db),
):
    rate_limiter.check(f"factory_reset:{current_user.id}", 5, 60)
    _verify_factory_auth(current_user, password=payload.password, factory_token=x_factory_token)
    if payload.confirm_phrase != "RESET_ORG_CONFIGURATION":
        raise HTTPException(status_code=400, detail="Exact confirmation phrase 'RESET_ORG_CONFIGURATION' is required")

    org = get_current_organisation(request, current_user, db)
    org_settings = _get_or_create_org_settings(db, org)

    # Automatic pre-reset snapshot so configuration recovery is always possible
    snap_data = build_customer_snapshot_payload(db, org.id)
    pre_snap = ConfigurationSnapshot(
        snapshot_uid=str(uuid.uuid4()),
        scope="customer",
        organisation_id=org.id,
        name=f"Auto Pre-Factory-Reset ({org.slug})",
        description="Automatic configuration backup taken before customer factory configuration reset.",
        config_version=1,
        schema_version="1.0",
        data_json=snap_data,
        change_summary="Automatic pre-reset snapshot",
        is_auto_pre_restore=True,
        created_by_user_id=current_user.id,
        created_by_label=current_user.username,
    )
    db.add(pre_snap)

    # Reset ONLY customer settings, NEVER entitlements/subscription/limits/ownership!
    org.default_interface_mode = "simple"
    org_settings.interface_mode = "simple"
    org_settings.branding_json = {}
    org_settings.basic_settings_json = {}
    org_settings.advanced_settings_json = {}
    org_settings.factory_config_json = {}

    log_audit(
        db,
        action="factory.configuration_reset",
        entity_type="organisation",
        entity_id=org.id,
        user_id=current_user.id,
        details={"pre_reset_snapshot_uid": pre_snap.snapshot_uid},
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    return {
        "message": "Customer configuration reset to defaults. Commercial edition, entitlements, and tournament data were preserved.",
        "pre_reset_snapshot_uid": pre_snap.snapshot_uid,
    }
