from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, JSON, String, Text
from app.core.database import Base
from app.models.auth import utcnow


class ConfigurationSnapshot(Base):
    __tablename__ = "configuration_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    snapshot_uid = Column(String(36), unique=True, nullable=False, index=True)
    scope = Column(String(20), nullable=False, default="customer", index=True)  # customer | platform
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=True, index=True)
    name = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    config_version = Column(Integer, nullable=False, default=1)
    schema_version = Column(String(32), nullable=False, default="1.0")
    data_json = Column(JSON, nullable=False, default=dict)
    change_summary = Column(Text, nullable=True)
    is_auto_pre_restore = Column(Boolean, nullable=False, default=False)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_by_seller_id = Column(Integer, ForeignKey("seller_admins.id"), nullable=True)
    created_by_label = Column(String(120), nullable=False, default="System")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
