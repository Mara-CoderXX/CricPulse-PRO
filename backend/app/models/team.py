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
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.core.database import Base
from app.models.auth import utcnow


class Team(Base):
    __tablename__ = "teams"
    __table_args__ = (UniqueConstraint("tournament_id", "name", name="uq_tournament_team_name"),)

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    team_code = Column(String(40), unique=True, nullable=False, index=True)
    registration_code = Column(String(50), unique=True, nullable=False, index=True)
    name = Column(String(150), nullable=False, index=True)
    short_name = Column(String(15), nullable=False)
    logo_url = Column(String(500), nullable=True)
    primary_color = Column(String(20), nullable=False, default="#00D4FF")
    secondary_color = Column(String(20), nullable=False, default="#7C3AED")

    owner_user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    owner_name = Column(String(150), nullable=False)
    owner_phone = Column(String(30), nullable=False)
    owner_email = Column(String(255), nullable=False)
    city = Column(String(120), nullable=False)
    representative_name = Column(String(150), nullable=True)
    representative_phone = Column(String(30), nullable=True)
    documents_json = Column(JSON, nullable=False, default=list)
    qr_code_path = Column(String(500), nullable=True)

    status = Column(String(30), nullable=False, default="pending", index=True)  # pending, approved, rejected
    rejection_reason = Column(Text, nullable=True)
    reviewed_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    initial_purse = Column(Numeric(14, 2), nullable=False, default=10000000)
    spent_purse = Column(Numeric(14, 2), nullable=False, default=0)
    remaining_purse = Column(Numeric(14, 2), nullable=False, default=10000000)
    players_count = Column(Integer, nullable=False, default=0)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    tournament = relationship("Tournament", back_populates="teams")
    members = relationship("TeamMember", back_populates="team", cascade="all, delete-orphan")
    bidders = relationship("TeamBidder", back_populates="team", cascade="all, delete-orphan")
    squad_entries = relationship("TeamSquad", back_populates="team", cascade="all, delete-orphan")


class TeamMember(Base):
    __tablename__ = "team_members"

    id = Column(Integer, primary_key=True, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    name = Column(String(150), nullable=False)
    role_title = Column(String(100), nullable=False)
    phone = Column(String(30), nullable=True)
    email = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    team = relationship("Team", back_populates="members")


class TeamBidder(Base):
    __tablename__ = "team_bidders"
    __table_args__ = (UniqueConstraint("team_id", "user_id", name="uq_team_bidder_user"),)

    id = Column(Integer, primary_key=True, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    bidder_name = Column(String(150), nullable=False)
    phone = Column(String(30), nullable=True)
    email = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False, index=True)
    nominated_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    team = relationship("Team", back_populates="bidders")


class TeamBidderPass(Base):
    __tablename__ = "team_bidder_passes"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="CASCADE"), nullable=False, index=True)
    pass_code = Column(String(60), unique=True, nullable=False, index=True)
    bidder_number = Column(Integer, nullable=False, default=1)
    authorised_bidder_name = Column(String(150), nullable=False)
    authorised_email = Column(String(255), nullable=False)
    authorised_phone = Column(String(30), nullable=True)
    activation_token_hash = Column(String(128), nullable=False)
    status = Column(String(30), nullable=False, default="issued", index=True)  # issued, activated, revoked
    expires_at = Column(DateTime(timezone=True), nullable=False)
    activated_at = Column(DateTime(timezone=True), nullable=True)
    activated_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
