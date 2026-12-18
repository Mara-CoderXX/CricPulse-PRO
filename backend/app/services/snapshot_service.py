from copy import deepcopy
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
import uuid
from fastapi import HTTPException
from sqlalchemy.orm import Session, joinedload

from app.models.commercial import Addon, AddonFeature, Edition, EditionFeature, Feature
from app.models.seller import GlobalConfig
from app.models.snapshot import ConfigurationSnapshot
from app.models.tenant import Organisation, OrganisationSetting
from app.models.tournament import AuctionSetting, PlayerCategory, Tournament

SENSITIVE_KEY_TOKENS = {
    "password",
    "hashed_password",
    "password_hash",
    "secret",
    "jwt",
    "api_key",
    "resend_api_key",
    "token",
    "refresh_token",
    "access_token",
    "private_key",
    "mfa_secret",
    "mfa_recovery",
    "factory_pin",
    "stream_key",
    "rtmp",
    "license_key",
    "remember_token",
    "credential",
}

PROTECTED_COMMERCIAL_KEYS = {
    "edition",
    "editions",
    "entitlements",
    "enabled_features",
    "subscription",
    "subscriptions",
    "addons",
    "limits",
    "usage_limits",
    "ownership",
    "owner_user_id",
}


def scrub_secrets(obj: Any) -> Any:
    """Recursively remove sensitive keys/secrets before saving or exporting a snapshot."""
    if isinstance(obj, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in obj.items():
            kl = str(k).lower()
            if any(tok in kl for tok in SENSITIVE_KEY_TOKENS):
                # Replace secret value with non-secret reference status
                cleaned[f"{k}_ref"] = {"configured": bool(v), "redacted": True}
                continue
            cleaned[k] = scrub_secrets(v)
        return cleaned
    if isinstance(obj, list):
        return [scrub_secrets(item) for item in obj]
    return obj


def _assert_no_forbidden_keys(obj: Any, forbid_commercial: bool = False, path: str = "") -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            kl = str(k).lower()
            if any(tok in kl for tok in SENSITIVE_KEY_TOKENS) and not kl.endswith("_ref"):
                raise HTTPException(status_code=400, detail=f"Snapshots must never contain secrets or credentials ({path}{k})")
            if forbid_commercial and kl in PROTECTED_COMMERCIAL_KEYS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Customer snapshots cannot store or overwrite seller-controlled commercial key '{k}'",
                )
            _assert_no_forbidden_keys(v, forbid_commercial=forbid_commercial, path=f"{path}{k}.")
    elif isinstance(obj, list):
        for item in obj:
            _assert_no_forbidden_keys(item, forbid_commercial=forbid_commercial, path=path)


def validate_snapshot_payload(scope: str, data: Dict[str, Any]) -> None:
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Snapshot data must be a JSON object")
    if data.get("schema_version") not in {"1.0"}:
        raise HTTPException(status_code=400, detail="Unsupported or missing snapshot schema_version")
    if scope == "customer":
        if "organisation_profile" not in data or "organisation_settings" not in data:
            raise HTTPException(status_code=400, detail="Invalid customer snapshot structure")
        mode = data["organisation_settings"].get("interface_mode", "simple")
        if mode not in {"simple", "advanced", "professional"}:
            raise HTTPException(status_code=400, detail=f"Invalid interface_mode '{mode}' in snapshot")
        _assert_no_forbidden_keys(data, forbid_commercial=True)
    elif scope == "platform":
        if "global_configs" not in data:
            raise HTTPException(status_code=400, detail="Invalid platform snapshot structure")
        _assert_no_forbidden_keys(data, forbid_commercial=False)
    else:
        raise HTTPException(status_code=400, detail="Unknown snapshot scope")


def build_customer_snapshot_payload(db: Session, organisation_id: int) -> Dict[str, Any]:
    org = db.query(Organisation).filter(Organisation.id == organisation_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    org_setting = db.query(OrganisationSetting).filter(OrganisationSetting.organisation_id == organisation_id).first()

    tournaments = (
        db.query(Tournament)
        .options(joinedload(Tournament.auction_settings), joinedload(Tournament.categories))
        .filter(Tournament.organisation_id == organisation_id)
        .order_by(Tournament.id.asc())
        .all()
    )

    payload = {
        "schema_version": "1.0",
        "scope": "customer",
        "organisation_profile": {
            "name": org.name,
            "org_type": org.org_type,
            "location": org.location,
            "contact_email": org.contact_email,
            "contact_phone": org.contact_phone,
            "logo_url": org.logo_url,
            "default_interface_mode": org.default_interface_mode,
        },
        "organisation_settings": {
            "interface_mode": org_setting.interface_mode if org_setting else org.default_interface_mode,
            "branding_json": scrub_secrets(org_setting.branding_json or {}) if org_setting else {},
            "basic_settings_json": scrub_secrets(org_setting.basic_settings_json or {}) if org_setting else {},
            "advanced_settings_json": scrub_secrets(org_setting.advanced_settings_json or {}) if org_setting else {},
            "factory_config_json": scrub_secrets(org_setting.factory_config_json or {}) if org_setting else {},
        },
        "tournaments_config": [
            {
                "id": t.id,
                "name": t.name,
                "short_name": t.short_name,
                "tournament_format": t.tournament_format,
                "is_public": t.is_public,
                "description": t.description,
                "auction_settings": {
                    "initial_purse": float(t.auction_settings.initial_purse),
                    "min_squad_size": t.auction_settings.min_squad_size,
                    "max_squad_size": t.auction_settings.max_squad_size,
                    "base_bid_increment": float(t.auction_settings.base_bid_increment),
                    "bid_increments_json": t.auction_settings.bid_increments_json or [],
                    "countdown_seconds": t.auction_settings.countdown_seconds,
                    "reset_countdown_on_bid": t.auction_settings.reset_countdown_on_bid,
                    "allow_rtm": t.auction_settings.allow_rtm,
                }
                if t.auction_settings
                else None,
                "categories": [
                    {
                        "code": c.code,
                        "name": c.name,
                        "base_price": float(c.base_price),
                        "min_per_team": c.min_per_team,
                        "max_per_team": c.max_per_team,
                        "sort_order": c.sort_order,
                    }
                    for c in sorted(t.categories, key=lambda x: x.sort_order)
                ],
            }
            for t in tournaments
        ],
    }
    return scrub_secrets(payload)


def build_platform_snapshot_payload(db: Session) -> Dict[str, Any]:
    configs = db.query(GlobalConfig).filter(GlobalConfig.is_sensitive == False).order_by(GlobalConfig.key.asc()).all()
    editions = (
        db.query(Edition)
        .options(joinedload(Edition.edition_features).joinedload(EditionFeature.feature))
        .order_by(Edition.sort_order.asc())
        .all()
    )
    addons = (
        db.query(Addon)
        .options(joinedload(Addon.addon_features).joinedload(AddonFeature.feature))
        .order_by(Addon.id.asc())
        .all()
    )
    features = db.query(Feature).order_by(Feature.id.asc()).all()

    return scrub_secrets(
        {
            "schema_version": "1.0",
            "scope": "platform",
            "global_configs": {c.key: c.value_json for c in configs},
            "editions": [
                {
                    "code": e.code,
                    "name": e.name,
                    "description": e.description,
                    "customer_description": e.customer_description,
                    "monthly_price_inr": float(e.monthly_price_inr),
                    "annual_price_inr": float(e.annual_price_inr),
                    "trial_days": e.trial_days,
                    "trial_enabled": e.trial_enabled,
                    "is_active_for_purchase": e.is_active_for_purchase,
                    "support_level": e.support_level,
                    "storage_limit_mb": e.storage_limit_mb,
                    "limits_json": e.limits_json or {},
                    "feature_keys": [ef.feature.key for ef in e.edition_features if ef.feature],
                }
                for e in editions
            ],
            "addons": [
                {
                    "code": a.code,
                    "name": a.name,
                    "description": a.description,
                    "monthly_price_inr": float(a.monthly_price_inr),
                    "annual_price_inr": float(a.annual_price_inr),
                    "one_time_price_inr": float(a.one_time_price_inr),
                    "billing_type": a.billing_type,
                    "is_active": a.is_active,
                    "dependencies_json": a.dependencies_json or [],
                    "feature_keys": [af.feature.key for af in a.addon_features if af.feature],
                }
                for a in addons
            ],
            "features": [
                {
                    "key": f.key,
                    "name": f.name,
                    "description": f.description,
                    "category": f.category,
                    "dependencies_json": f.dependencies_json or [],
                    "is_active": f.is_active,
                    "is_addon_eligible": f.is_addon_eligible,
                    "is_retired": f.is_retired,
                }
                for f in features
            ],
        }
    )


def compute_snapshot_diff(before: Any, after: Any, prefix: str = "") -> List[Dict[str, Any]]:
    diffs: List[Dict[str, Any]] = []
    if isinstance(before, dict) and isinstance(after, dict):
        all_keys = sorted(set(before.keys()) | set(after.keys()))
        for k in all_keys:
            p = f"{prefix}.{k}" if prefix else str(k)
            if k not in before:
                diffs.append({"path": p, "change_type": "added", "before": None, "after": after[k]})
            elif k not in after:
                diffs.append({"path": p, "change_type": "removed", "before": before[k], "after": None})
            else:
                diffs.extend(compute_snapshot_diff(before[k], after[k], p))
    elif before != after:
        diffs.append({"path": prefix or "root", "change_type": "modified", "before": before, "after": after})
    return diffs


def summarize_snapshot_diff(diffs: List[Dict[str, Any]]) -> str:
    if not diffs:
        return "No configuration differences detected"
    counts = {"added": 0, "removed": 0, "modified": 0}
    for d in diffs:
        counts[d["change_type"]] = counts.get(d["change_type"], 0) + 1
    return f"{len(diffs)} change(s): {counts['modified']} modified, {counts['added']} added, {counts['removed']} removed"


def apply_customer_snapshot_restore(
    db: Session,
    organisation_id: int,
    snapshot: ConfigurationSnapshot,
    actor_user_id: int,
    actor_label: str,
) -> Tuple[ConfigurationSnapshot, List[Dict[str, Any]]]:
    """Validate snapshot, capture automatic pre-restore snapshot, and apply inside savepoint."""
    data = deepcopy(snapshot.data_json)
    validate_snapshot_payload("customer", data)

    current_payload = build_customer_snapshot_payload(db, organisation_id)
    diffs = compute_snapshot_diff(current_payload, data)

    # Create automatic pre-restore snapshot BEFORE applying restore
    pre_restore = ConfigurationSnapshot(
        snapshot_uid=str(uuid.uuid4()),
        scope="customer",
        organisation_id=organisation_id,
        name=f"Auto Pre-Restore before '{snapshot.name}'",
        description=f"Automatic safety snapshot captured prior to restoring {snapshot.snapshot_uid}",
        config_version=snapshot.config_version,
        schema_version="1.0",
        data_json=current_payload,
        change_summary=summarize_snapshot_diff(diffs),
        is_auto_pre_restore=True,
        created_by_user_id=actor_user_id,
        created_by_label=actor_label,
    )
    db.add(pre_restore)

    org = db.query(Organisation).filter(Organisation.id == organisation_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    org_setting = db.query(OrganisationSetting).filter(OrganisationSetting.organisation_id == organisation_id).first()
    if not org_setting:
        org_setting = OrganisationSetting(organisation_id=organisation_id)
        db.add(org_setting)

    with db.begin_nested():
        prof = data["organisation_profile"]
        if prof.get("name"):
            org.name = str(prof["name"])[:200]
        if prof.get("org_type"):
            org.org_type = str(prof["org_type"])[:60]
        org.location = prof.get("location")
        org.contact_email = prof.get("contact_email")
        org.contact_phone = prof.get("contact_phone")
        org.logo_url = prof.get("logo_url")
        org.default_interface_mode = prof.get("default_interface_mode", org.default_interface_mode)

        cfg = data["organisation_settings"]
        org_setting.interface_mode = cfg.get("interface_mode", org.default_interface_mode)
        org_setting.branding_json = scrub_secrets(cfg.get("branding_json", {}))
        org_setting.basic_settings_json = scrub_secrets(cfg.get("basic_settings_json", {}))
        org_setting.advanced_settings_json = scrub_secrets(cfg.get("advanced_settings_json", {}))
        org_setting.factory_config_json = scrub_secrets(cfg.get("factory_config_json", {}))

        # Restore matching existing tournament auction settings / rule configs (never deleting tournaments or touching entitlements)
        t_map = {
            t.id: t
            for t in db.query(Tournament)
            .options(joinedload(Tournament.auction_settings))
            .filter(Tournament.organisation_id == organisation_id)
            .all()
        }
        for t_cfg in data.get("tournaments_config", []):
            t_obj = t_map.get(t_cfg.get("id"))
            if not t_obj:
                continue
            if t_cfg.get("tournament_format"):
                t_obj.tournament_format = str(t_cfg["tournament_format"])[:40]
            if "is_public" in t_cfg:
                t_obj.is_public = bool(t_cfg["is_public"])
            as_cfg = t_cfg.get("auction_settings")
            if as_cfg and t_obj.auction_settings:
                t_obj.auction_settings.initial_purse = as_cfg.get("initial_purse", t_obj.auction_settings.initial_purse)
                t_obj.auction_settings.min_squad_size = int(as_cfg.get("min_squad_size", t_obj.auction_settings.min_squad_size))
                t_obj.auction_settings.max_squad_size = int(as_cfg.get("max_squad_size", t_obj.auction_settings.max_squad_size))
                t_obj.auction_settings.base_bid_increment = as_cfg.get("base_bid_increment", t_obj.auction_settings.base_bid_increment)
                t_obj.auction_settings.bid_increments_json = as_cfg.get("bid_increments_json", t_obj.auction_settings.bid_increments_json)
                t_obj.auction_settings.countdown_seconds = int(as_cfg.get("countdown_seconds", t_obj.auction_settings.countdown_seconds))
                t_obj.auction_settings.reset_countdown_on_bid = bool(as_cfg.get("reset_countdown_on_bid", True))
                t_obj.auction_settings.allow_rtm = bool(as_cfg.get("allow_rtm", False))

    return pre_restore, diffs


def apply_platform_snapshot_restore(
    db: Session,
    snapshot: ConfigurationSnapshot,
    seller_id: int,
    seller_label: str,
) -> Tuple[ConfigurationSnapshot, List[Dict[str, Any]]]:
    data = deepcopy(snapshot.data_json)
    validate_snapshot_payload("platform", data)

    current_payload = build_platform_snapshot_payload(db)
    diffs = compute_snapshot_diff(current_payload, data)

    pre_restore = ConfigurationSnapshot(
        snapshot_uid=str(uuid.uuid4()),
        scope="platform",
        organisation_id=None,
        name=f"Auto Pre-Restore Platform ({snapshot.name})",
        description=f"Automatic pre-restore snapshot before {snapshot.snapshot_uid}",
        config_version=snapshot.config_version,
        schema_version="1.0",
        data_json=current_payload,
        change_summary=summarize_snapshot_diff(diffs),
        is_auto_pre_restore=True,
        created_by_seller_id=seller_id,
        created_by_label=seller_label,
    )
    db.add(pre_restore)

    with db.begin_nested():
        for k, v in (data.get("global_configs") or {}).items():
            row = db.query(GlobalConfig).filter(GlobalConfig.key == k).first()
            safe_val = scrub_secrets(v)
            if row:
                if not row.is_sensitive:
                    row.value_json = safe_val
                    row.updated_by_seller_id = seller_id
            else:
                db.add(GlobalConfig(key=k, value_json=safe_val, is_sensitive=False, updated_by_seller_id=seller_id))

        fmap = {f.key: f for f in db.query(Feature).all()}
        for ed_data in data.get("editions") or []:
            ed = db.query(Edition).filter(Edition.code == ed_data["code"]).first()
            if not ed:
                continue
            ed.name = ed_data.get("name", ed.name)
            ed.description = ed_data.get("description", ed.description)
            ed.customer_description = ed_data.get("customer_description", ed.customer_description)
            ed.monthly_price_inr = ed_data.get("monthly_price_inr", ed.monthly_price_inr)
            ed.annual_price_inr = ed_data.get("annual_price_inr", ed.annual_price_inr)
            ed.trial_days = ed_data.get("trial_days", ed.trial_days)
            ed.trial_enabled = ed_data.get("trial_enabled", ed.trial_enabled)
            ed.limits_json = ed_data.get("limits_json", ed.limits_json)
            if "feature_keys" in ed_data:
                db.query(EditionFeature).filter(EditionFeature.edition_id == ed.id).delete()
                for fk in ed_data["feature_keys"]:
                    if fk in fmap:
                        db.add(EditionFeature(edition_id=ed.id, feature_id=fmap[fk].id))

    return pre_restore, diffs
