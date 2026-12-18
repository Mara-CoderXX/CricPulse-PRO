from datetime import datetime, timedelta, timezone
import secrets
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, require_roles
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import ROLE_DEFINITIONS, hash_password, hash_token
from app.models.auth import PasswordResetToken, Role, User
from app.models.commercial import Addon, Edition
from app.models.tenant import OnboardingProgress, Organisation, OrganisationMember, OrganisationSetting, UserPreference
from app.models.tournament import AuctionSetting, Tournament
from app.services.email_service import send_staff_invite_email, snapshot_email_config
from app.services.entitlements import check_usage_limit, evaluate_organisation_entitlements, get_current_organisation
from app.services.utils import log_audit

router = APIRouter(prefix="/onboarding", tags=["Customer Onboarding"])


class OnboardingStepSaveRequest(BaseModel):
    current_step: int = Field(..., ge=1, le=8)
    completed_steps: Optional[List[int]] = None
    step_data: Dict[str, Any] = Field(default_factory=dict)


class OnboardingInviteItem(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=4, max_length=255)
    role_name: str = Field("scorer")


class OnboardingCompleteRequest(BaseModel):
    org_name: Optional[str] = Field(None, min_length=2, max_length=200)
    org_type: Optional[str] = None
    location: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    logo_url: Optional[str] = None
    interface_mode: str = Field("simple", pattern="^(simple|advanced|professional)$")
    create_tournament: bool = True
    tournament_name: Optional[str] = None
    tournament_short_name: Optional[str] = None
    tournament_city: Optional[str] = None
    tournament_format: str = "T20"
    expected_teams: int = Field(8, ge=2, le=128)
    expected_players: int = Field(120, ge=10, le=5000)
    auction_required: bool = True
    scoring_required: bool = True
    initial_purse: float = Field(10000000, ge=10000)
    min_squad_size: int = Field(11, ge=1, le=30)
    max_squad_size: int = Field(18, ge=1, le=35)
    base_bid_increment: float = Field(50000, ge=100)
    invites: List[OnboardingInviteItem] = Field(default_factory=list)


def _get_or_create_progress(db: Session, org: Organisation, user_id: Optional[int] = None) -> OnboardingProgress:
    prog = db.query(OnboardingProgress).filter(OnboardingProgress.organisation_id == org.id).first()
    if not prog:
        prog = OnboardingProgress(
            organisation_id=org.id,
            current_step=1,
            completed_steps_json=[],
            draft_data_json={
                "org_name": org.name,
                "org_type": org.org_type,
                "location": org.location or "",
                "contact_email": org.contact_email or "",
                "contact_phone": org.contact_phone or "",
                "interface_mode": org.default_interface_mode or "simple",
            },
            is_completed=org.onboarding_completed,
            updated_by_user_id=user_id,
        )
        db.add(prog)
        db.flush()
    return prog


@router.get("")
def get_onboarding_state(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    prog = _get_or_create_progress(db, org, current_user.id)
    entitlements = evaluate_organisation_entitlements(db, org.id)
    addons = db.query(Addon).filter(Addon.is_active == True).order_by(Addon.id.asc()).all()
    editions = db.query(Edition).filter(Edition.is_active_for_purchase == True).order_by(Edition.sort_order.asc()).all()

    roles_catalog = [
        {"name": k, "display_name": v["display_name"], "description": v["description"]}
        for k, v in ROLE_DEFINITIONS.items()
        if k not in {"super_admin"}
    ]
    db.commit()

    return {
        "organisation": {
            "id": org.id,
            "name": org.name,
            "org_type": org.org_type,
            "location": org.location,
            "contact_email": org.contact_email,
            "contact_phone": org.contact_phone,
            "logo_url": org.logo_url,
            "default_interface_mode": org.default_interface_mode,
            "onboarding_completed": org.onboarding_completed,
        },
        "progress": {
            "current_step": prog.current_step,
            "completed_steps": prog.completed_steps_json or [],
            "draft_data": prog.draft_data_json or {},
            "is_completed": prog.is_completed,
            "updated_at": prog.updated_at.isoformat() if prog.updated_at else None,
        },
        "entitlements": entitlements,
        "recommended_addons": [
            {
                "code": a.code,
                "name": a.name,
                "description": a.description,
                "monthly_price_inr": float(a.monthly_price_inr),
            }
            for a in addons
        ],
        "available_editions": [
            {"code": e.code, "name": e.name, "monthly_price_inr": float(e.monthly_price_inr)}
            for e in editions
        ],
        "invitable_roles": roles_catalog,
    }


@router.put("/step")
def autosave_onboarding_step(
    payload: OnboardingStepSaveRequest,
    request: Request,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    prog = _get_or_create_progress(db, org, current_user.id)
    entitlements = evaluate_organisation_entitlements(db, org.id)

    merged_draft = dict(prog.draft_data_json or {})
    merged_draft.update(payload.step_data or {})
    prog.draft_data_json = merged_draft
    prog.current_step = payload.current_step
    prog.updated_by_user_id = current_user.id

    if payload.completed_steps is not None:
        prog.completed_steps_json = sorted(set(int(s) for s in payload.completed_steps if 1 <= int(s) <= 8))
    elif payload.current_step > 1:
        prev = set(prog.completed_steps_json or [])
        prev.add(payload.current_step - 1)
        prog.completed_steps_json = sorted(prev)

    # Helpful capacity advisory without failing autosave
    warnings = []
    limits = entitlements.get("limits", {})
    exp_teams = merged_draft.get("expected_teams")
    max_teams = limits.get("max_teams_per_tournament")
    if isinstance(exp_teams, int) and isinstance(max_teams, int) and max_teams > 0 and exp_teams > max_teams:
        warnings.append(f"Your plan permits up to {max_teams} teams per tournament; {exp_teams} requires a plan upgrade or seller override.")
    exp_players = merged_draft.get("expected_players")
    max_players = limits.get("max_players_per_tournament")
    if isinstance(exp_players, int) and isinstance(max_players, int) and max_players > 0 and exp_players > max_players:
        warnings.append(f"Your plan permits up to {max_players} players per tournament; {exp_players} requires a plan upgrade or seller override.")

    db.commit()
    return {
        "current_step": prog.current_step,
        "completed_steps": prog.completed_steps_json,
        "draft_data": prog.draft_data_json,
        "warnings": warnings,
    }


@router.post("/complete")
def complete_onboarding(
    payload: OnboardingCompleteRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "tournament_admin", "operator")),
    db: Session = Depends(get_db),
):
    org = get_current_organisation(request, current_user, db)
    prog = _get_or_create_progress(db, org, current_user.id)

    if payload.org_name:
        org.name = payload.org_name.strip()
    if payload.org_type:
        org.org_type = payload.org_type.strip()
    if payload.location is not None:
        org.location = payload.location.strip()
    if payload.contact_email is not None:
        org.contact_email = payload.contact_email.strip().lower()
    if payload.contact_phone is not None:
        org.contact_phone = payload.contact_phone.strip()
    if payload.logo_url is not None:
        org.logo_url = payload.logo_url.strip()

    org.default_interface_mode = payload.interface_mode
    org.onboarding_completed = True

    org_setting = db.query(OrganisationSetting).filter(OrganisationSetting.organisation_id == org.id).first()
    if not org_setting:
        org_setting = OrganisationSetting(organisation_id=org.id, interface_mode=payload.interface_mode)
        db.add(org_setting)
    else:
        org_setting.interface_mode = payload.interface_mode

    pref = db.query(UserPreference).filter(UserPreference.user_id == current_user.id).first()
    if not pref:
        db.add(UserPreference(user_id=current_user.id, interface_mode=payload.interface_mode))
    else:
        pref.interface_mode = payload.interface_mode

    created_tournament = None
    if payload.create_tournament and payload.tournament_name:
        check_usage_limit(db, org.id, "active_tournaments")
        t_name = payload.tournament_name.strip()
        short = (payload.tournament_short_name or "".join(w[0] for w in t_name.split()[:4])).upper()[:12] or "CUP"
        created_tournament = Tournament(
            organisation_id=org.id,
            name=t_name,
            short_name=short,
            season="2026",
            city=(payload.tournament_city or org.location or "Local Ground").strip(),
            tournament_format=payload.tournament_format,
            status="registration_open",
            created_by=current_user.id,
        )
        db.add(created_tournament)
        db.flush()
        db.add(
            AuctionSetting(
                tournament_id=created_tournament.id,
                initial_purse=payload.initial_purse,
                min_squad_size=payload.min_squad_size,
                max_squad_size=payload.max_squad_size,
                base_bid_increment=payload.base_bid_increment,
            )
        )

    invited_results = []
    pending_invite_emails = []
    for inv in payload.invites:
        role_obj = db.query(Role).filter(Role.name == inv.role_name).first() or db.query(Role).filter(Role.name == "viewer").first()
        email_clean = inv.email.strip().lower()
        existing_u = db.query(User).filter(or_(User.email == email_clean, User.username == email_clean)).first()
        if existing_u:
            existing_mem = (
                db.query(OrganisationMember)
                .filter(OrganisationMember.organisation_id == org.id, OrganisationMember.user_id == existing_u.id)
                .first()
            )
            if not existing_mem:
                db.add(OrganisationMember(organisation_id=org.id, user_id=existing_u.id, role_id=role_obj.id, is_default=False, is_active=True))
            invited_results.append({"email": email_clean, "status": "added_existing_user", "role": role_obj.name})
        else:
            check_usage_limit(db, org.id, "users")
            uname = f"{email_clean.split('@')[0]}_{secrets.token_hex(2)}"
            temp_pw = secrets.token_urlsafe(12)
            new_u = User(
                email=email_clean,
                username=uname,
                full_name=inv.full_name.strip(),
                hashed_password=hash_password(temp_pw),
                role_id=role_obj.id,
                is_active=True,
                is_verified=False,
            )
            db.add(new_u)
            db.flush()
            db.add(OrganisationMember(organisation_id=org.id, user_id=new_u.id, role_id=role_obj.id, is_default=True, is_active=True))
            invite_tok = secrets.token_urlsafe(32)
            db.add(
                PasswordResetToken(
                    user_id=new_u.id,
                    token=None,
                    token_hash=hash_token(invite_tok),
                    expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
                )
            )
            pending_invite_emails.append((email_clean, new_u.full_name, org.name, role_obj.display_name, uname, invite_tok))
            invited_results.append({"email": email_clean, "username": uname, "status": "invited", "role": role_obj.name})

    prog.current_step = 8
    prog.completed_steps_json = [1, 2, 3, 4, 5, 6, 7, 8]
    prog.is_completed = True
    prog.updated_by_user_id = current_user.id

    log_audit(
        db,
        action="onboarding.completed",
        entity_type="organisation",
        entity_id=org.id,
        user_id=current_user.id,
        details={
            "interface_mode": payload.interface_mode,
            "tournament_created": created_tournament.id if created_tournament else None,
            "invites_count": len(invited_results),
        },
        ip_address=get_client_ip(request),
        organisation_id=org.id,
    )
    db.commit()
    if pending_invite_emails:
        app_url = get_settings().APP_PUBLIC_URL
        email_cfg = snapshot_email_config(db)
        for em, fn, oname, rdisplay, uname, tok in pending_invite_emails:
            background_tasks.add_task(
                send_staff_invite_email,
                em,
                fn,
                oname,
                rdisplay,
                uname,
                tok,
                app_url,
                email_cfg,
            )
    return {
        "onboarding_completed": True,
        "interface_mode": payload.interface_mode,
        "organisation_id": org.id,
        "tournament": {"id": created_tournament.id, "name": created_tournament.name} if created_tournament else None,
        "invited_members": invited_results,
    }
