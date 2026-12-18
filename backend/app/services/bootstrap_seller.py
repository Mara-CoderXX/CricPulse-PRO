"""Secure CLI helper to bootstrap the first Seller Admin or Customer Organisation Admin in production."""
import argparse
import getpass
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.mfa import build_totp_uri, generate_recovery_codes, generate_totp_secret
from app.core.security import hash_password
from app.models.auth import Role, User
from app.models.seller import SellerAdmin
from app.models.tenant import Organisation, OrganisationMember, OrganisationSetting
from app.services.feature_registry import ensure_commercial_catalogue
from app.services.seed import ensure_roles_and_permissions


def create_seller_admin(
    db: Session,
    email: str,
    username: str,
    full_name: str,
    password: str,
    enable_mfa: bool = True,
) -> dict:
    if len(password) < 12:
        raise ValueError("Seller password must be at least 12 characters")
    existing = db.query(SellerAdmin).filter((SellerAdmin.email == email.lower()) | (SellerAdmin.username == username.lower())).first()
    if existing:
        raise ValueError("Seller admin with that email or username already exists")

    secret = generate_totp_secret() if enable_mfa else None
    plain_codes, hash_codes = generate_recovery_codes() if enable_mfa else ([], [])
    seller = SellerAdmin(
        email=email.lower(),
        username=username.lower(),
        full_name=full_name,
        hashed_password=hash_password(password),
        mfa_enabled=enable_mfa,
        mfa_secret=secret,
        mfa_recovery_hashes_json=hash_codes,
        is_active=True,
    )
    db.add(seller)
    db.commit()
    db.refresh(seller)
    return {
        "id": seller.id,
        "username": seller.username,
        "mfa_enabled": enable_mfa,
        "totp_uri": build_totp_uri(secret, seller.email) if secret else None,
        "recovery_codes": plain_codes,
    }


def create_customer_org_admin(
    db: Session,
    org_name: str,
    org_slug: str,
    email: str,
    username: str,
    full_name: str,
    password: str,
) -> dict:
    if len(password) < 10:
        raise ValueError("Admin password must be at least 10 characters")
    role_map = ensure_roles_and_permissions(db)
    ensure_commercial_catalogue(db)
    org = Organisation(
        name=org_name,
        slug=org_slug.lower(),
        org_type="tournament_operator",
        status="active",
        default_interface_mode="simple",
        onboarding_completed=False,
    )
    db.add(org)
    db.flush()
    db.add(OrganisationSetting(organisation_id=org.id, interface_mode="simple"))
    user = User(
        email=email.lower(),
        username=username.lower(),
        full_name=full_name,
        hashed_password=hash_password(password),
        role_id=role_map["org_admin"].id,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.flush()
    db.add(OrganisationMember(organisation_id=org.id, user_id=user.id, role_id=user.role_id, is_default=True, is_active=True))
    db.commit()
    return {"organisation_id": org.id, "user_id": user.id, "username": user.username}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Bootstrap first CricPulse Seller or Customer Admin")
    parser.add_argument("kind", choices=["seller", "customer"])
    parser.add_argument("--email", required=True)
    parser.add_argument("--username", required=True)
    parser.add_argument("--full-name", required=True)
    parser.add_argument("--org-name", default="Default Cricket Organisation")
    parser.add_argument("--org-slug", default="default-org")
    parser.add_argument("--no-mfa", action="store_true")
    args = parser.parse_args()

    pw = getpass.getpass("Password: ")
    session = SessionLocal()
    try:
        if args.kind == "seller":
            res = create_seller_admin(session, args.email, args.username, args.full_name, pw, enable_mfa=not args.no_mfa)
            print("Created Seller Admin:", res["username"])
            if res["totp_uri"]:
                print("TOTP URI:", res["totp_uri"])
                print("Recovery Codes (save securely):", ", ".join(res["recovery_codes"]))
        else:
            res = create_customer_org_admin(session, args.org_name, args.org_slug, args.email, args.username, args.full_name, pw)
            print("Created Customer Org Admin:", res)
    finally:
        session.close()
