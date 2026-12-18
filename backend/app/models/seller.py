from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import relationship
from app.core.database import Base
from app.models.auth import utcnow


class SellerAdmin(Base):
    __tablename__ = "seller_admins"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    username = Column(String(100), unique=True, nullable=False, index=True)
    full_name = Column(String(150), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    mfa_enabled = Column(Boolean, nullable=False, default=False)
    mfa_secret = Column(String(128), nullable=True)
    mfa_recovery_hashes_json = Column(JSON, nullable=False, default=list)
    failed_attempts = Column(Integer, nullable=False, default=0)
    locked_until = Column(DateTime(timezone=True), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    sessions = relationship("SellerSession", back_populates="seller", cascade="all, delete-orphan")


class SellerSession(Base):
    __tablename__ = "seller_sessions"

    id = Column(Integer, primary_key=True, index=True)
    seller_id = Column(Integer, ForeignKey("seller_admins.id", ondelete="CASCADE"), nullable=False, index=True)
    jti = Column(String(100), unique=True, nullable=False, index=True)
    refresh_jti_hash = Column(String(128), nullable=True, index=True)
    mfa_verified = Column(Boolean, nullable=False, default=False)
    is_revoked = Column(Boolean, nullable=False, default=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    seller = relationship("SellerAdmin", back_populates="sessions")


class SellerAuditLog(Base):
    __tablename__ = "seller_audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    seller_id = Column(Integer, ForeignKey("seller_admins.id", ondelete="SET NULL"), nullable=True, index=True)
    target_organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="SET NULL"), nullable=True, index=True)
    action = Column(String(100), nullable=False, index=True)
    entity_type = Column(String(60), nullable=False, index=True)
    entity_id = Column(String(80), nullable=True)
    metadata_json = Column(JSON, nullable=False, default=dict)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class GlobalConfig(Base):
    __tablename__ = "global_configs"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), unique=True, nullable=False, index=True)
    value_json = Column(JSON, nullable=False, default=dict)
    is_sensitive = Column(Boolean, nullable=False, default=False)
    updated_by_seller_id = Column(Integer, ForeignKey("seller_admins.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class SalesInquiry(Base):
    __tablename__ = "sales_inquiries"

    id = Column(Integer, primary_key=True, index=True)
    reference_id = Column(String(40), unique=True, nullable=False, index=True)
    full_name = Column(String(120), nullable=False)
    email = Column(String(255), nullable=False, index=True)
    organisation_name = Column(String(180), nullable=False)
    organisation_type = Column(String(60), nullable=False, default="local_organiser")
    interested_package = Column(String(80), nullable=True)
    notes = Column(Text, nullable=True)
    status = Column(String(30), nullable=False, default="new", index=True)  # new, contacted, provisioned, dismissed
    handled_by_seller_id = Column(Integer, ForeignKey("seller_admins.id", ondelete="SET NULL"), nullable=True)
    handled_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
