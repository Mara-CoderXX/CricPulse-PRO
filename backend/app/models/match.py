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
from app.core.database import Base
from app.models.auth import utcnow


class Match(Base):
    __tablename__ = "matches"

    id = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False, index=True)
    match_number = Column(Integer, nullable=False, default=1)
    match_title = Column(String(200), nullable=False)
    team_a_id = Column(Integer, ForeignKey("teams.id"), nullable=False, index=True)
    team_b_id = Column(Integer, ForeignKey("teams.id"), nullable=False, index=True)
    venue = Column(String(200), nullable=True)
    overs_limit = Column(Integer, nullable=False, default=20)
    status = Column(String(30), nullable=False, default="scheduled", index=True)  # scheduled, live, innings_break, completed

    toss_winner_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    toss_decision = Column(String(10), nullable=True)  # bat, bowl
    winner_team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    result_summary = Column(String(255), nullable=True)
    active_overlay = Column(String(40), nullable=False, default="score_bug")  # score_bug, between_overs, scorecard, stinger, clean_feed
    overlay_payload_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class MatchInnings(Base):
    __tablename__ = "match_innings"

    id = Column(Integer, primary_key=True, index=True)
    match_id = Column(Integer, ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True)
    innings_number = Column(Integer, nullable=False)  # 1 or 2
    batting_team_id = Column(Integer, ForeignKey("teams.id"), nullable=False)
    bowling_team_id = Column(Integer, ForeignKey("teams.id"), nullable=False)
    runs = Column(Integer, nullable=False, default=0)
    wickets = Column(Integer, nullable=False, default=0)
    balls_bowled = Column(Integer, nullable=False, default=0)  # legal deliveries
    extras = Column(Integer, nullable=False, default=0)
    target_runs = Column(Integer, nullable=True)

    striker_player_id = Column(Integer, ForeignKey("players.id"), nullable=True)
    non_striker_player_id = Column(Integer, ForeignKey("players.id"), nullable=True)
    bowler_player_id = Column(Integer, ForeignKey("players.id"), nullable=True)
    is_completed = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class BallEvent(Base):
    __tablename__ = "ball_events"

    id = Column(Integer, primary_key=True, index=True)
    match_id = Column(Integer, ForeignKey("matches.id", ondelete="CASCADE"), nullable=False, index=True)
    innings_id = Column(Integer, ForeignKey("match_innings.id", ondelete="CASCADE"), nullable=False, index=True)
    over_number = Column(Integer, nullable=False, default=0)
    ball_number = Column(Integer, nullable=False, default=1)

    batsman_id = Column(Integer, ForeignKey("players.id"), nullable=True)
    non_striker_id = Column(Integer, ForeignKey("players.id"), nullable=True)
    bowler_id = Column(Integer, ForeignKey("players.id"), nullable=True)

    runs_off_bat = Column(Integer, nullable=False, default=0)
    extra_type = Column(String(20), nullable=False, default="none")  # none, wide, noball, bye, legbye
    extra_runs = Column(Integer, nullable=False, default=0)
    is_wicket = Column(Boolean, nullable=False, default=False)
    wicket_type = Column(String(40), nullable=True)
    dismissed_player_id = Column(Integer, ForeignKey("players.id"), nullable=True)

    commentary_text = Column(Text, nullable=False)
    is_undone = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
