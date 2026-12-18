from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.core.database import Base
from app.models.auth import utcnow


class Organisation(Base):
    __tablename__ = "organisations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False, index=True)
    slug = Column(String(120), unique=True, nullable=False, index=True)
    org_type = Column(String(60), nullable=False, default="local_organiser")
    logo_url = Column(String(500), nullable=True)
    location = Column(String(200), nullable=True)
    contact_email = Column(String(255), nullable=True)
    contact_phone = Column(String(30), nullable=True)
    status = Column(String(30), nullable=False, default="active", index=True)  # active, suspended
    default_interface_mode = Column(String(20), nullable=False, default="simple")  # simple, advanced, professional
    onboarding_completed = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    members = relationship("OrganisationMember", back_populates="organisation", cascade="all, delete-orphan")
    settings = relationship("OrganisationSetting", back_populates="organisation", uselist=False, cascade="all, delete-orphan")


class OrganisationMember(Base):
    __tablename__ = "organisation_members"
    __table_args__ = (UniqueConstraint("organisation_id", "user_id", name="uq_org_member"),)

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False, index=True)
    is_default = Column(Boolean, nullable=False, default=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    organisation = relationship("Organisation", back_populates="members")
    user = relationship("User")
    role = relationship("Role")


class OrganisationSetting(Base):
    __tablename__ = "organisation_settings"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    interface_mode = Column(String(20), nullable=False, default="simple")
    branding_json = Column(JSON, nullable=False, default=dict)
    basic_settings_json = Column(JSON, nullable=False, default=dict)
    advanced_settings_json = Column(JSON, nullable=False, default=dict)
    factory_config_json = Column(JSON, nullable=False, default=dict)
    factory_pin_hash = Column(String(255), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    organisation = relationship("Organisation", back_populates="settings")


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    interface_mode = Column(String(20), nullable=True)  # null -> inherit org default
    theme = Column(String(30), nullable=False, default="night")
    locale = Column(String(20), nullable=False, default="en-IN")
    timezone = Column(String(60), nullable=False, default="Asia/Kolkata")
    notifications_json = Column(JSON, nullable=False, default=dict)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class OnboardingProgress(Base):
    __tablename__ = "onboarding_progress"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    current_step = Column(Integer, nullable=False, default=1)
    completed_steps_json = Column(JSON, nullable=False, default=list)
    draft_data_json = Column(JSON, nullable=False, default=dict)
    is_completed = Column(Boolean, nullable=False, default=False)
    updated_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
