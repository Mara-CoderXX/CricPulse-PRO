from sqlalchemy import (
    Boolean,
    Column,
    Date,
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


class Player(Base):
    __tablename__ = "players"
    __table_args__ = (
        UniqueConstraint("tournament_id", "email", name="uq_tournament_player_email"),
    )

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    player_code = Column(String(40), unique=True, nullable=False, index=True)
    full_name = Column(String(150), nullable=False, index=True)
    photo_url = Column(String(500), nullable=True)
    date_of_birth = Column(Date, nullable=True)
    mobile = Column(String(30), nullable=False)
    email = Column(String(255), nullable=False, index=True)
    city = Column(String(120), nullable=False)

    batting_style = Column(String(80), nullable=False, default="Right-hand bat")
    bowling_style = Column(String(80), nullable=False, default="Right-arm medium")
    primary_role = Column(String(50), nullable=False, index=True)  # Batsman, Bowler, All-rounder, Wicketkeeper
    classification = Column(String(50), nullable=False, default="District", index=True)  # Local, District, State, etc.
    playing_experience = Column(String(255), nullable=True)
    previous_teams = Column(Text, nullable=True)
    stats_json = Column(
        JSON,
        nullable=False,
        default=lambda: {
            "matches": 0,
            "runs": 0,
            "wickets": 0,
            "batting_avg": 0.0,
            "strike_rate": 0.0,
            "economy": 0.0,
            "highest_score": "0",
            "best_bowling": "0/0",
        },
    )
    achievements = Column(Text, nullable=True)
    preferred_category = Column(String(80), nullable=True)
    category_id = Column(Integer, ForeignKey("player_categories.id"), nullable=True, index=True)

    base_price = Column(Numeric(14, 2), nullable=False, default=50000)
    sold_price = Column(Numeric(14, 2), nullable=True)
    sold_team_id = Column(Integer, ForeignKey("teams.id"), nullable=True, index=True)

    status = Column(String(30), nullable=False, default="pending", index=True)
    # pending, approved, rejected, queued, on_auction, sold, unsold
    qr_code_path = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    tournament = relationship("Tournament", back_populates="players")
    registrations = relationship(
        "PlayerRegistration",
        foreign_keys="PlayerRegistration.player_id",
        back_populates="player",
        cascade="all, delete-orphan",
    )


class PlayerRegistrationLink(Base):
    __tablename__ = "player_registration_links"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    token = Column(String(80), unique=True, nullable=False, index=True)
    label = Column(String(120), nullable=False, default="Open Player Trial QR")
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    max_submissions = Column(Integer, nullable=True)
    submissions_count = Column(Integer, nullable=False, default=0)
    required_fields_json = Column(
        JSON,
        nullable=False,
        default=lambda: ["full_name", "mobile", "email", "city", "primary_role"],
    )
    qr_code_path = Column(String(500), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class PlayerRegistration(Base):
    __tablename__ = "player_registrations"

    id = Column(Integer, primary_key=True, index=True)
    player_id = Column(Integer, ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    registration_link_id = Column(Integer, ForeignKey("player_registration_links.id", ondelete="SET NULL"), nullable=True)
    registration_code = Column(String(50), unique=True, nullable=False, index=True)
    documents_json = Column(JSON, nullable=False, default=list)
    verification_notes = Column(Text, nullable=True)
    correction_note = Column(Text, nullable=True)
    duplicate_of_player_id = Column(Integer, ForeignKey("players.id", ondelete="SET NULL"), nullable=True)
    reviewed_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    status = Column(String(30), nullable=False, default="pending", index=True)  # pending, under_review, correction_requested, approved, rejected, withdrawn
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    player = relationship("Player", foreign_keys=[player_id], back_populates="registrations")
