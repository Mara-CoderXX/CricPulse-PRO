from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
)
from app.core.database import Base
from app.models.auth import utcnow


class SubscriptionPlan(Base):
    __tablename__ = "subscription_plans"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(40), unique=True, nullable=False, index=True)  # trial, district_pro, mega_league
    name = Column(String(120), nullable=False)
    tagline = Column(String(255), nullable=True)
    price_inr = Column(Numeric(12, 2), nullable=False, default=0)
    duration_days = Column(Integer, nullable=False, default=30)
    max_tournaments = Column(Integer, nullable=False, default=1)
    max_teams = Column(Integer, nullable=False, default=8)
    max_players = Column(Integer, nullable=False, default=150)
    features_json = Column(JSON, nullable=False, default=list)
    is_popular = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SubscriptionLicense(Base):
    __tablename__ = "subscription_licenses"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="SET NULL"), nullable=True, index=True)
    license_key = Column(String(64), unique=True, nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("subscription_plans.id"), nullable=False, index=True)
    buyer_name = Column(String(150), nullable=False)
    buyer_email = Column(String(255), nullable=False, index=True)
    organization_name = Column(String(200), nullable=False)
    payment_reference = Column(String(120), nullable=True)
    amount_paid_inr = Column(Numeric(12, 2), nullable=False, default=0)
    status = Column(String(30), nullable=False, default="active", index=True)  # active, expired, revoked
    activated_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    remember_token = Column(String(128), unique=True, nullable=True, index=True)
    device_label = Column(String(120), nullable=True)
    activated_at = Column(DateTime(timezone=True), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
