from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Set
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.auth import User
from app.models.commercial import (
    Addon,
    CustomEntitlement,
    Edition,
    EditionFeature,
    Feature,
    OrganisationAddon,
    OrganisationSubscription,
    UsageCounter,
)
from app.models.match import Match
from app.models.player import Player
from app.models.team import Team
from app.models.tenant import Organisation, OrganisationMember
from app.models.tournament import Tournament


def _aware_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def resolve_user_organisation(
    db: Session,
    user: User,
    requested_org_id: Optional[int] = None,
) -> Organisation:
    """Resolve the active organisation for a user, enforcing membership."""
    q = db.query(OrganisationMember).filter(
        OrganisationMember.user_id == user.id,
        OrganisationMember.is_active == True,
    )
    if requested_org_id is not None:
        member = q.filter(OrganisationMember.organisation_id == requested_org_id).first()
        if not member:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not belong to the requested organisation",
            )
    else:
        member = q.order_by(OrganisationMember.is_default.desc(), OrganisationMember.id.asc()).first()

    if not member:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User is not assigned to any organisation",
        )
    org = db.query(Organisation).filter(Organisation.id == member.organisation_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")
    return org


def get_current_organisation(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Organisation:
    raw_hdr = request.headers.get("X-Organisation-ID")
    req_org_id: Optional[int] = None
    if raw_hdr:
        try:
            req_org_id = int(raw_hdr)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid X-Organisation-ID header")
    return resolve_user_organisation(db, current_user, requested_org_id=req_org_id)


def assert_tournament_in_org(db: Session, tournament_id: int, organisation_id: int) -> Tournament:
    t = db.query(Tournament).filter(Tournament.id == tournament_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Tournament not found")
    if t.organisation_id is not None and t.organisation_id != organisation_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-organisation access denied")
    return t


def get_upgrade_suggestion(db: Session, feature_key: Optional[str] = None, metric_key: Optional[str] = None) -> Dict[str, Any]:
    editions = (
        db.query(Edition)
        .options(joinedload(Edition.edition_features).joinedload(EditionFeature.feature))
        .filter(Edition.is_active_for_purchase == True)
        .order_by(Edition.sort_order.asc())
        .all()
    )
    suggested_edition = None
    if feature_key:
        for ed in editions:
            keys = {ef.feature.key for ef in ed.edition_features if ef.feature}
            if feature_key in keys:
                suggested_edition = {"code": ed.code, "name": ed.name, "monthly_price_inr": float(ed.monthly_price_inr)}
                break
    elif metric_key:
        # Suggest higher edition
        if len(editions) > 1:
            ed = editions[-1]
            suggested_edition = {"code": ed.code, "name": ed.name, "monthly_price_inr": float(ed.monthly_price_inr)}

    suggested_addon = None
    if feature_key:
        addons = db.query(Addon).filter(Addon.is_active == True).all()
        for ad in addons:
            ad_keys = {af.feature.key for af in ad.addon_features if af.feature}
            if feature_key in ad_keys:
                suggested_addon = {"code": ad.code, "name": ad.name, "monthly_price_inr": float(ad.monthly_price_inr)}
                break

    return {
        "edition": suggested_edition,
        "addon": suggested_addon,
    }


def evaluate_organisation_entitlements(db: Session, organisation_id: int) -> Dict[str, Any]:
    org = db.query(Organisation).filter(Organisation.id == organisation_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")

    now = datetime.now(timezone.utc)
    all_features = {f.key: f for f in db.query(Feature).all()}

    sub = (
        db.query(OrganisationSubscription)
        .options(joinedload(OrganisationSubscription.edition))
        .filter(OrganisationSubscription.organisation_id == organisation_id)
        .order_by(OrganisationSubscription.id.desc())
        .first()
    )

    sub_status = "none"
    edition = None
    is_sub_active = False
    limits: Dict[str, Any] = {}
    days_remaining = 0

    if sub:
        edition = sub.edition
        exp = _aware_utc(sub.expires_at)
        grace_exp = _aware_utc(sub.grace_ends_at)
        sub_status = sub.status

        if sub.status in {"active", "trialing"}:
            if exp and exp > now:
                is_sub_active = True
                days_remaining = max(0, (exp - now).days)
            elif grace_exp and grace_exp > now:
                is_sub_active = True
                sub_status = "grace"
                days_remaining = max(0, (grace_exp - now).days)
            else:
                sub_status = "expired"
                sub.status = "expired"
                db.flush()
        elif sub.status == "grace" and grace_exp and grace_exp > now:
            is_sub_active = True
            days_remaining = max(0, (grace_exp - now).days)

        # Grandfathered limits take precedence over mutable edition defaults
        base_limits = dict(sub.grandfathered_limits_json or (edition.limits_json if edition else {}) or {})
        override_limits = dict(sub.seller_override_limits_json or {})
        limits = {**base_limits, **override_limits}

    if org.status == "suspended":
        is_sub_active = False
        sub_status = "suspended"

    candidate_keys: Set[str] = set()
    feature_sources: Dict[str, str] = {}

    if is_sub_active and edition:
        ed_feats = (
            db.query(EditionFeature)
            .options(joinedload(EditionFeature.feature))
            .filter(EditionFeature.edition_id == edition.id)
            .all()
        )
        for ef in ed_feats:
            if ef.feature:
                candidate_keys.add(ef.feature.key)
                feature_sources[ef.feature.key] = f"edition:{edition.code}"

    # Active add-ons
    active_addons_out: List[Dict[str, Any]] = []
    if is_sub_active:
        org_addons = (
            db.query(OrganisationAddon)
            .options(joinedload(OrganisationAddon.addon))
            .filter(
                OrganisationAddon.organisation_id == organisation_id,
                OrganisationAddon.status == "active",
            )
            .all()
        )
        for oa in org_addons:
            exp = _aware_utc(oa.expires_at)
            if exp and exp <= now:
                oa.status = "expired"
                continue
            if oa.addon and oa.addon.is_active:
                active_addons_out.append({
                    "id": oa.id,
                    "code": oa.addon.code,
                    "name": oa.addon.name,
                    "source": oa.source,
                    "expires_at": exp.isoformat() if exp else None,
                })
                for af in oa.addon.addon_features:
                    if af.feature:
                        candidate_keys.add(af.feature.key)
                        feature_sources[af.feature.key] = f"addon:{oa.addon.code}"

    # Seller-approved custom entitlements
    if org.status != "suspended":
        customs = (
            db.query(CustomEntitlement)
            .options(joinedload(CustomEntitlement.feature))
            .filter(CustomEntitlement.organisation_id == organisation_id)
            .all()
        )
        for ce in customs:
            exp = _aware_utc(ce.expires_at)
            if exp and exp <= now:
                continue
            if ce.feature:
                if ce.enabled:
                    candidate_keys.add(ce.feature.key)
                    feature_sources[ce.feature.key] = "custom_entitlement"
                else:
                    candidate_keys.discard(ce.feature.key)
                    feature_sources.pop(ce.feature.key, None)

    # Filter globally deactivated/retired features and enforce transitive dependency closure
    globally_enabled = {
        k for k in candidate_keys
        if (f := all_features.get(k)) is not None and f.is_active and not f.is_retired
    }
    effective_keys: Set[str] = set(globally_enabled)
    changed = True
    while changed:
        changed = False
        for k in list(effective_keys):
            deps = all_features[k].dependencies_json or []
            if any(d not in effective_keys for d in deps):
                effective_keys.discard(k)
                changed = True

    unavailable_reasons: Dict[str, str] = {}
    for k, feat in all_features.items():
        if k in effective_keys:
            continue
        if org.status == "suspended":
            unavailable_reasons[k] = "Organisation account is suspended."
        elif not is_sub_active:
            unavailable_reasons[k] = f"Subscription is {sub_status}. Activate or renew a plan."
        elif not feat.is_active or feat.is_retired:
            unavailable_reasons[k] = "Feature is currently disabled or retired by the platform administrator."
        elif k in candidate_keys:
            missing_deps = [d for d in (feat.dependencies_json or []) if d not in effective_keys]
            unavailable_reasons[k] = f"Requires prerequisite module(s): {', '.join(missing_deps)}."
        else:
            unavailable_reasons[k] = f"Not included in {edition.name if edition else 'current plan'}. Upgrade or purchase an add-on."

    # Usage metrics & near-limit warnings (read-only during evaluation to stay concurrency-safe)
    active_tournaments = (
        db.query(Tournament)
        .filter(
            Tournament.organisation_id == organisation_id,
            Tournament.status.notin_(["completed", "archived"]),
        )
        .count()
    )
    total_tournaments = db.query(Tournament).filter(Tournament.organisation_id == organisation_id).count()
    org_users = (
        db.query(OrganisationMember)
        .filter(OrganisationMember.organisation_id == organisation_id, OrganisationMember.is_active == True)
        .count()
    )
    concurrent_matches = (
        db.query(Match)
        .join(Tournament, Tournament.id == Match.tournament_id)
        .filter(Tournament.organisation_id == organisation_id, Match.status.in_(["live", "innings_break"]))
        .count()
    )

    usage = {
        "active_tournaments": active_tournaments,
        "total_tournaments": total_tournaments,
        "users": org_users,
        "concurrent_matches": concurrent_matches,
    }

    limit_mapping = {
        "active_tournaments": "max_active_tournaments",
        "total_tournaments": "max_total_tournaments",
        "users": "max_users",
        "concurrent_matches": "max_concurrent_matches",
    }
    warnings: List[Dict[str, Any]] = []
    for u_key, l_key in limit_mapping.items():
        lim = limits.get(l_key)
        if isinstance(lim, int) and lim > 0:
            cur = usage[u_key]
            pct = round((cur / lim) * 100, 1)
            if cur >= lim:
                warnings.append({"metric": u_key, "current": cur, "limit": lim, "pct": pct, "severity": "exceeded"})
            elif pct >= 80:
                warnings.append({"metric": u_key, "current": cur, "limit": lim, "pct": pct, "severity": "near_limit"})

    return {
        "organisation_id": org.id,
        "organisation_name": org.name,
        "organisation_status": org.status,
        "subscription_id": sub.id if sub else None,
        "subscription_status": sub_status,
        "billing_cycle": sub.billing_cycle if sub else None,
        "is_active": is_sub_active,
        "days_remaining": days_remaining,
        "expires_at": _aware_utc(sub.expires_at).isoformat() if (sub and sub.expires_at) else None,
        "edition": {
            "id": edition.id,
            "code": edition.code,
            "name": edition.name,
            "support_level": edition.support_level,
        } if edition else None,
        "active_addons": active_addons_out,
        "enabled_features": sorted(effective_keys),
        "feature_sources": {k: feature_sources.get(k, "unknown") for k in sorted(effective_keys)},
        "unavailable_features": unavailable_reasons,
        "limits": limits,
        "usage": usage,
        "warnings": warnings,
    }


def require_feature(feature_key: str) -> Callable:
    def dependency(
        org: Organisation = Depends(get_current_organisation),
        db: Session = Depends(get_db),
    ) -> Dict[str, Any]:
        ent = evaluate_organisation_entitlements(db, org.id)
        if feature_key not in ent["enabled_features"]:
            reason = ent["unavailable_features"].get(feature_key, "Feature not available in your current subscription")
            suggestion = get_upgrade_suggestion(db, feature_key=feature_key)
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail={
                    "code": "FEATURE_NOT_ENTITLED",
                    "message": reason,
                    "required_feature": feature_key,
                    "current_edition": ent["edition"]["name"] if ent["edition"] else None,
                    "upgrade_suggestion": suggestion,
                },
            )
        return ent

    return dependency


def check_usage_limit(
    db: Session,
    organisation_id: int,
    metric_key: str,
    tournament_id: Optional[int] = None,
    proposed_increment: int = 1,
) -> None:
    ent = evaluate_organisation_entitlements(db, organisation_id)
    if not ent["is_active"]:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail={
                "code": "SUBSCRIPTION_INACTIVE",
                "message": f"Organisation subscription is {ent['subscription_status']}.",
                "upgrade_suggestion": get_upgrade_suggestion(db, metric_key=metric_key),
            },
        )

    limits = ent["limits"]
    current_val = 0
    limit_val: Optional[int] = None
    label = metric_key

    if metric_key == "active_tournaments":
        current_val = ent["usage"]["active_tournaments"]
        limit_val = limits.get("max_active_tournaments")
        label = "active tournaments"
    elif metric_key == "total_tournaments":
        current_val = ent["usage"]["total_tournaments"]
        limit_val = limits.get("max_total_tournaments")
        label = "total tournaments"
    elif metric_key == "users":
        current_val = ent["usage"]["users"]
        limit_val = limits.get("max_users")
        label = "organisation users"
    elif metric_key == "concurrent_matches":
        current_val = ent["usage"]["concurrent_matches"]
        limit_val = limits.get("max_concurrent_matches")
        label = "concurrent live matches"
    elif metric_key == "teams_per_tournament" and tournament_id is not None:
        current_val = db.query(Team).filter(Team.tournament_id == tournament_id).count()
        limit_val = limits.get("max_teams_per_tournament")
        label = "teams per tournament"
    elif metric_key == "players_per_tournament" and tournament_id is not None:
        current_val = db.query(Player).filter(Player.tournament_id == tournament_id).count()
        limit_val = limits.get("max_players_per_tournament")
        label = "players per tournament"

    if isinstance(limit_val, int) and limit_val >= 0 and (current_val + proposed_increment) > limit_val:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail={
                "code": "USAGE_LIMIT_EXCEEDED",
                "message": (
                    f"Usage limit reached for {label} ({current_val}/{limit_val}). "
                    "Upgrade your edition or request a limit override from the Seller Control Centre."
                ),
                "metric": metric_key,
                "current": current_val,
                "limit": limit_val,
                "current_edition": ent["edition"]["name"] if ent["edition"] else None,
                "upgrade_suggestion": get_upgrade_suggestion(db, metric_key=metric_key),
            },
        )
