"""phase1_security_and_auction_integrity

Revision ID: p1a2b3c4d5e6
Revises: 4b3990a2d7ab
Create Date: 2026-12-18 19:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "p1a2b3c4d5e6"
down_revision: Union[str, None] = "4b3990a2d7ab"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("user_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("refresh_jti_hash", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("family_id", sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.create_index(batch_op.f("ix_user_sessions_refresh_jti_hash"), ["refresh_jti_hash"], unique=False)
        batch_op.create_index(batch_op.f("ix_user_sessions_family_id"), ["family_id"], unique=False)

    with op.batch_alter_table("password_reset_tokens", schema=None) as batch_op:
        batch_op.alter_column("token", existing_type=sa.String(length=128), nullable=True)
        batch_op.add_column(sa.Column("token_hash", sa.String(length=128), nullable=True))
        batch_op.create_index(batch_op.f("ix_password_reset_tokens_token_hash"), ["token_hash"], unique=True)

    with op.batch_alter_table("auction_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("event_seq", sa.Integer(), nullable=False, server_default="0"))

    with op.batch_alter_table("bids", schema=None) as batch_op:
        batch_op.create_unique_constraint("uq_bid_session_client_req", ["session_id", "client_request_id"])

    op.create_table(
        "auction_audit_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("tournament_id", sa.Integer(), nullable=False),
        sa.Column("session_id", sa.Integer(), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("event_type", sa.String(length=60), nullable=False),
        sa.Column("previous_state_json", sa.JSON(), nullable=False),
        sa.Column("new_state_json", sa.JSON(), nullable=False),
        sa.Column("transaction_ref", sa.String(length=120), nullable=True),
        sa.Column("client_request_id", sa.String(length=80), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["session_id"], ["auction_sessions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["tournament_id"], ["tournaments.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("auction_audit_events", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_auction_audit_events_created_at"), ["created_at"], unique=False)
        batch_op.create_index(batch_op.f("ix_auction_audit_events_event_type"), ["event_type"], unique=False)
        batch_op.create_index(batch_op.f("ix_auction_audit_events_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_auction_audit_events_seq"), ["seq"], unique=False)
        batch_op.create_index(batch_op.f("ix_auction_audit_events_session_id"), ["session_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_auction_audit_events_tournament_id"), ["tournament_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_auction_audit_events_user_id"), ["user_id"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("auction_audit_events", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_auction_audit_events_user_id"))
        batch_op.drop_index(batch_op.f("ix_auction_audit_events_tournament_id"))
        batch_op.drop_index(batch_op.f("ix_auction_audit_events_session_id"))
        batch_op.drop_index(batch_op.f("ix_auction_audit_events_seq"))
        batch_op.drop_index(batch_op.f("ix_auction_audit_events_id"))
        batch_op.drop_index(batch_op.f("ix_auction_audit_events_event_type"))
        batch_op.drop_index(batch_op.f("ix_auction_audit_events_created_at"))
    op.drop_table("auction_audit_events")

    with op.batch_alter_table("bids", schema=None) as batch_op:
        batch_op.drop_constraint("uq_bid_session_client_req", type_="unique")

    with op.batch_alter_table("auction_sessions", schema=None) as batch_op:
        batch_op.drop_column("event_seq")

    with op.batch_alter_table("password_reset_tokens", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_password_reset_tokens_token_hash"))
        batch_op.drop_column("token_hash")
        batch_op.alter_column("token", existing_type=sa.String(length=128), nullable=False)

    with op.batch_alter_table("user_sessions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_user_sessions_family_id"))
        batch_op.drop_index(batch_op.f("ix_user_sessions_refresh_jti_hash"))
        batch_op.drop_column("rotated_at")
        batch_op.drop_column("family_id")
        batch_op.drop_column("refresh_jti_hash")
