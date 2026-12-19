from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.core.database import Base
from app.models.auth import utcnow


class Feature(Base):
    __tablename__ = "features"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(80), unique=True, nullable=False, index=True)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=False, default="")
    category = Column(String(60), nullable=False, default="core", index=True)
    dependencies_json = Column(JSON, nullable=False, default=list)
    config_schema_json = Column(JSON, nullable=False, default=dict)
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    is_addon_eligible = Column(Boolean, nullable=False, default=True)
    is_retired = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Edition(Base):
    __tablename__ = "editions"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(60), unique=True, nullable=False, index=True)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=False, default="")
    customer_description = Column(Text, nullable=False, default="")
    monthly_price_inr = Column(Numeric(12, 2), nullable=False, default=0)
    annual_price_inr = Column(Numeric(12, 2), nullable=False, default=0)
    price_tag_label = Column(String(80), nullable=True)  # e.g. "Custom Quote", "₹1,499/mo", "Free Starter"
    trial_days = Column(Integer, nullable=False, default=14)
    trial_enabled = Column(Boolean, nullable=False, default=True)
    trial_claim_note = Column(String(200), nullable=False, default="Provisioned on request via Trial Onboarding / Sales Activation")
    is_active_for_purchase = Column(Boolean, nullable=False, default=True)
    support_level = Column(String(60), nullable=False, default="standard")
    storage_limit_mb = Column(Integer, nullable=False, default=512)
    limits_json = Column(JSON, nullable=False, default=dict)
    sort_order = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    edition_features = relationship("EditionFeature", back_populates="edition", cascade="all, delete-orphan")


class EditionFeature(Base):
    __tablename__ = "edition_features"
    __table_args__ = (UniqueConstraint("edition_id", "feature_id", name="uq_edition_feature"),)

    id = Column(Integer, primary_key=True, index=True)
    edition_id = Column(Integer, ForeignKey("editions.id", ondelete="CASCADE"), nullable=False, index=True)
    feature_id = Column(Integer, ForeignKey("features.id", ondelete="CASCADE"), nullable=False, index=True)

    edition = relationship("Edition", back_populates="edition_features")
    feature = relationship("Feature")


class Addon(Base):
    __tablename__ = "addons"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(80), unique=True, nullable=False, index=True)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=False, default="")
    monthly_price_inr = Column(Numeric(12, 2), nullable=False, default=0)
    annual_price_inr = Column(Numeric(12, 2), nullable=False, default=0)
    one_time_price_inr = Column(Numeric(12, 2), nullable=False, default=0)
    billing_type = Column(String(30), nullable=False, default="recurring")  # recurring, one_time
    is_active = Column(Boolean, nullable=False, default=True)
    dependencies_json = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    addon_features = relationship("AddonFeature", back_populates="addon", cascade="all, delete-orphan")


class AddonFeature(Base):
    __tablename__ = "addon_features"
    __table_args__ = (UniqueConstraint("addon_id", "feature_id", name="uq_addon_feature"),)

    id = Column(Integer, primary_key=True, index=True)
    addon_id = Column(Integer, ForeignKey("addons.id", ondelete="CASCADE"), nullable=False, index=True)
    feature_id = Column(Integer, ForeignKey("features.id", ondelete="CASCADE"), nullable=False, index=True)

    addon = relationship("Addon", back_populates="addon_features")
    feature = relationship("Feature")


class OrganisationSubscription(Base):
    __tablename__ = "organisation_subscriptions"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    edition_id = Column(Integer, ForeignKey("editions.id"), nullable=False, index=True)
    billing_cycle = Column(String(30), nullable=False, default="monthly")  # monthly, annual, trial, manual
    status = Column(String(30), nullable=False, default="active", index=True)  # active, trialing, grace, expired, cancelled, suspended
    started_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    grace_ends_at = Column(DateTime(timezone=True), nullable=True)
    grandfathered_limits_json = Column(JSON, nullable=False, default=dict)
    seller_override_limits_json = Column(JSON, nullable=False, default=dict)
    license_id = Column(Integer, ForeignKey("subscription_licenses.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    edition = relationship("Edition")


class OrganisationAddon(Base):
    __tablename__ = "organisation_addons"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    addon_id = Column(Integer, ForeignKey("addons.id", ondelete="CASCADE"), nullable=False, index=True)
    source = Column(String(30), nullable=False, default="purchased")  # purchased, promotional, temporary, custom
    status = Column(String(30), nullable=False, default="active", index=True)  # active, revoked, expired
    starts_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    granted_by_seller_id = Column(Integer, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    addon = relationship("Addon")


class CustomEntitlement(Base):
    __tablename__ = "custom_entitlements"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    feature_id = Column(Integer, ForeignKey("features.id", ondelete="CASCADE"), nullable=False, index=True)
    enabled = Column(Boolean, nullable=False, default=True)
    reason = Column(Text, nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    approved_by_seller_id = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    feature = relationship("Feature")


class UsageCounter(Base):
    __tablename__ = "usage_counters"
    __table_args__ = (UniqueConstraint("organisation_id", "metric_key", name="uq_org_usage_metric"),)

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    metric_key = Column(String(60), nullable=False, index=True)
    current_value = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class PaymentTransaction(Base):
    __tablename__ = "payment_transactions"

    id = Column(Integer, primary_key=True, index=True)
    transaction_uid = Column(String(64), unique=True, nullable=False, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="SET NULL"), nullable=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    purchase_type = Column(String(30), nullable=False, default="edition")  # edition, addon, renewal
    edition_id = Column(Integer, ForeignKey("editions.id", ondelete="SET NULL"), nullable=True)
    addon_id = Column(Integer, ForeignKey("addons.id", ondelete="SET NULL"), nullable=True)
    billing_cycle = Column(String(30), nullable=False, default="monthly")  # monthly, annual, one_time
    provider = Column(String(30), nullable=False, default="razorpay")  # razorpay, stripe, manual
    currency = Column(String(10), nullable=False, default="INR")
    amount_paise = Column(BigInteger, nullable=False, default=0)
    provider_order_id = Column(String(120), nullable=True, index=True)
    provider_payment_id = Column(String(120), unique=True, nullable=True, index=True)
    provider_signature = Column(String(256), nullable=True)
    status = Column(String(30), nullable=False, default="created", index=True)  # created, paid, failed, refunded
    buyer_name = Column(String(150), nullable=True)
    buyer_email = Column(String(255), nullable=True)
    organisation_name = Column(String(200), nullable=True)
    org_type = Column(String(60), nullable=True)
    metadata_json = Column(JSON, nullable=False, default=dict)
    paid_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    edition = relationship("Edition")
    addon = relationship("Addon")
