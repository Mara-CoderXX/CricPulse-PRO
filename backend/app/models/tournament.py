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


class Tournament(Base):
    __tablename__ = "tournaments"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=True, index=True)
    name = Column(String(200), nullable=False, index=True)
    short_name = Column(String(40), nullable=False)
    season = Column(String(40), nullable=False, default="2026")
    city = Column(String(120), nullable=False)
    venue = Column(String(200), nullable=True)
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    status = Column(String(40), nullable=False, default="registration_open", index=True)
    description = Column(Text, nullable=True)
    logo_url = Column(String(500), nullable=True)
    is_public = Column(Boolean, nullable=False, default=True)
    tournament_format = Column(String(40), nullable=False, default="T20")
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    admins = relationship("TournamentAdmin", back_populates="tournament", cascade="all, delete-orphan")
    categories = relationship("PlayerCategory", back_populates="tournament", cascade="all, delete-orphan")
    auction_settings = relationship("AuctionSetting", back_populates="tournament", uselist=False, cascade="all, delete-orphan")
    teams = relationship("Team", back_populates="tournament", cascade="all, delete-orphan")
    players = relationship("Player", back_populates="tournament", cascade="all, delete-orphan")
    auction_sessions = relationship("AuctionSession", back_populates="tournament", cascade="all, delete-orphan")


class TournamentAdmin(Base):
    __tablename__ = "tournament_admins"
    __table_args__ = (UniqueConstraint("tournament_id", "user_id", name="uq_tournament_admin"),)

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    tournament = relationship("Tournament", back_populates="admins")


class PlayerCategory(Base):
    __tablename__ = "player_categories"
    __table_args__ = (UniqueConstraint("tournament_id", "code", name="uq_tournament_category_code"),)

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    code = Column(String(40), nullable=False)
    base_price = Column(Numeric(14, 2), nullable=False, default=50000)
    min_per_team = Column(Integer, nullable=False, default=0)
    max_per_team = Column(Integer, nullable=False, default=25)
    color = Column(String(30), nullable=False, default="#00D4FF")
    sort_order = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    tournament = relationship("Tournament", back_populates="categories")


class AuctionSetting(Base):
    __tablename__ = "auction_settings"

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    initial_purse = Column(Numeric(14, 2), nullable=False, default=10000000)  # 1 Crore default
    min_squad_size = Column(Integer, nullable=False, default=11)
    max_squad_size = Column(Integer, nullable=False, default=18)
    base_bid_increment = Column(Numeric(14, 2), nullable=False, default=50000)
    bid_increments_json = Column(
        JSON,
        nullable=False,
        default=lambda: [
            {"up_to": 500000, "increment": 25000},
            {"up_to": 2000000, "increment": 50000},
            {"up_to": 5000000, "increment": 100000},
            {"up_to": None, "increment": 200000},
        ],
    )
    countdown_seconds = Column(Integer, nullable=False, default=30)
    reset_countdown_on_bid = Column(Boolean, nullable=False, default=True)
    allow_rtm = Column(Boolean, nullable=False, default=False)
    currency_symbol = Column(String(10), nullable=False, default="₹")
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    tournament = relationship("Tournament", back_populates="auction_settings")
