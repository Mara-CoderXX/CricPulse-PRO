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


class AuctionSession(Base):
    __tablename__ = "auction_sessions"

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False, default="Main Auction")
    status = Column(String(30), nullable=False, default="idle", index=True)  # idle, live, paused, completed

    current_player_id = Column(Integer, ForeignKey("players.id"), nullable=True)
    current_queue_id = Column(Integer, nullable=True)
    current_bid = Column(Numeric(14, 2), nullable=True)
    current_bidder_team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    current_bidder_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    countdown_remaining = Column(Integer, nullable=False, default=30)
    countdown_total = Column(Integer, nullable=False, default=30)
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)

    active_overlay = Column(String(50), nullable=False, default="live")
    overlay_team_id = Column(Integer, nullable=True)
    last_result_id = Column(Integer, nullable=True)
    event_seq = Column(Integer, nullable=False, default=0)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    tournament = relationship("Tournament", back_populates="auction_sessions")
    queue_items = relationship("AuctionQueue", back_populates="session", cascade="all, delete-orphan")


class AuctionQueue(Base):
    __tablename__ = "auction_queue"
    __table_args__ = (UniqueConstraint("session_id", "player_id", name="uq_session_player_queue"),)

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("auction_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    player_id = Column(Integer, ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    queue_order = Column(Integer, nullable=False, index=True)
    lot_number = Column(String(30), nullable=False)
    status = Column(String(30), nullable=False, default="waiting", index=True)  # waiting, active, sold, unsold, skipped
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    session = relationship("AuctionSession", back_populates="queue_items")


class Bid(Base):
    __tablename__ = "bids"
    __table_args__ = (UniqueConstraint("session_id", "client_request_id", name="uq_bid_session_client_req"),)

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("auction_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    player_id = Column(Integer, ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="CASCADE"), nullable=False, index=True)
    bidder_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    amount = Column(Numeric(14, 2), nullable=False)
    bid_type = Column(String(20), nullable=False, default="bid")  # opening, bid, operator
    is_undone = Column(Boolean, nullable=False, default=False)
    client_request_id = Column(String(80), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class AuctionResult(Base):
    __tablename__ = "auction_results"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("auction_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    player_id = Column(Integer, ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    winning_team_id = Column(Integer, ForeignKey("teams.id"), nullable=True, index=True)
    final_price = Column(Numeric(14, 2), nullable=False, default=0)
    base_price = Column(Numeric(14, 2), nullable=False, default=0)
    status = Column(String(20), nullable=False, index=True)  # sold, unsold
    confirmed_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    is_undone = Column(Boolean, nullable=False, default=False)
    undone_at = Column(DateTime(timezone=True), nullable=True)
    undone_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class TeamSquad(Base):
    __tablename__ = "team_squads"
    __table_args__ = (UniqueConstraint("tournament_id", "player_id", name="uq_squad_tournament_player"),)

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="CASCADE"), nullable=False, index=True)
    player_id = Column(Integer, ForeignKey("players.id", ondelete="CASCADE"), nullable=False, index=True)
    purchase_price = Column(Numeric(14, 2), nullable=False)
    auction_result_id = Column(Integer, ForeignKey("auction_results.id"), nullable=True)
    acquired_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    team = relationship("Team", back_populates="squad_entries")


class PurseTransaction(Base):
    __tablename__ = "purse_transactions"

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="CASCADE"), nullable=False, index=True)
    player_id = Column(Integer, ForeignKey("players.id"), nullable=True)
    auction_result_id = Column(Integer, ForeignKey("auction_results.id"), nullable=True)
    transaction_type = Column(String(40), nullable=False)  # initial_allocation, player_purchase, undo_refund, adjustment
    amount = Column(Numeric(14, 2), nullable=False)
    balance_before = Column(Numeric(14, 2), nullable=False)
    balance_after = Column(Numeric(14, 2), nullable=False)
    description = Column(Text, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class AuctionAuditEvent(Base):
    __tablename__ = "auction_audit_events"

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("auction_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    seq = Column(Integer, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    event_type = Column(String(60), nullable=False, index=True)
    previous_state_json = Column(JSON, nullable=False, default=dict)
    new_state_json = Column(JSON, nullable=False, default=dict)
    transaction_ref = Column(String(120), nullable=True)
    client_request_id = Column(String(80), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
