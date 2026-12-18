from sqlalchemy import BigInteger, Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from app.core.database import Base
from app.models.auth import utcnow


class Sponsor(Base):
    __tablename__ = "sponsors"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    tier = Column(String(40), nullable=False, default="associate")  # title, powered_by, associate, kit
    logo_url = Column(String(500), nullable=True)
    website_url = Column(String(500), nullable=True)
    contact_name = Column(String(120), nullable=True)
    contact_email = Column(String(255), nullable=True)
    amount_paise = Column(BigInteger, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SponsorPlacement(Base):
    __tablename__ = "sponsor_placements"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    sponsor_id = Column(Integer, ForeignKey("sponsors.id", ondelete="CASCADE"), nullable=False, index=True)
    slot = Column(String(60), nullable=False)  # scoreboard_banner, broadcast_bug, jersey, perimeter_board, stream_overlay
    impressions_count = Column(Integer, nullable=False, default=0)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class TournamentFinancialEntry(Base):
    __tablename__ = "tournament_financial_entries"

    id = Column(Integer, primary_key=True, index=True)
    organisation_id = Column(Integer, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    entry_type = Column(String(20), nullable=False)  # income | expense
    category = Column(String(60), nullable=False, default="other")
    description = Column(String(300), nullable=False)
    amount_paise = Column(BigInteger, nullable=False, default=0)
    reference_no = Column(String(100), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
