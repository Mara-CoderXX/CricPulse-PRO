"""Phases F-G: tokenised player QR registration links & desk team bidder passes

Revision ID: p5d6e7f8a9b0
Revises: p4a5b6c7d8e9
Create Date: 2026-12-18 20:18:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "p5d6e7f8a9b0"
down_revision = "p4a5b6c7d8e9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "player_registration_links",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tournament_id", sa.Integer(), sa.ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token", sa.String(length=80), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False, server_default="Open Player Trial QR"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("max_submissions", sa.Integer(), nullable=True),
        sa.Column("submissions_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("required_fields_json", sa.JSON(), nullable=False),
        sa.Column("qr_code_path", sa.String(length=500), nullable=True),
        sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("token", name="uq_player_reg_link_token"),
    )
    op.create_index("ix_player_registration_links_organisation_id", "player_registration_links", ["organisation_id"])
    op.create_index("ix_player_registration_links_tournament_id", "player_registration_links", ["tournament_id"])
    op.create_index("ix_player_registration_links_token", "player_registration_links", ["token"])

    with op.batch_alter_table("player_registrations") as batch_op:
        batch_op.add_column(sa.Column("registration_link_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("correction_note", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("duplicate_of_player_id", sa.Integer(), nullable=True))

    op.create_table(
        "team_bidder_passes",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tournament_id", sa.Integer(), sa.ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("team_id", sa.Integer(), sa.ForeignKey("teams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("pass_code", sa.String(length=60), nullable=False),
        sa.Column("bidder_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("authorised_bidder_name", sa.String(length=150), nullable=False),
        sa.Column("authorised_email", sa.String(length=255), nullable=False),
        sa.Column("authorised_phone", sa.String(length=30), nullable=True),
        sa.Column("activation_token_hash", sa.String(length=128), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="issued"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("activated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("activated_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("pass_code", name="uq_team_bidder_pass_code"),
    )
    op.create_index("ix_team_bidder_passes_organisation_id", "team_bidder_passes", ["organisation_id"])
    op.create_index("ix_team_bidder_passes_team_id", "team_bidder_passes", ["team_id"])
    op.create_index("ix_team_bidder_passes_pass_code", "team_bidder_passes", ["pass_code"])


def downgrade() -> None:
    op.drop_index("ix_team_bidder_passes_pass_code", table_name="team_bidder_passes")
    op.drop_index("ix_team_bidder_passes_team_id", table_name="team_bidder_passes")
    op.drop_index("ix_team_bidder_passes_organisation_id", table_name="team_bidder_passes")
    op.drop_table("team_bidder_passes")

    with op.batch_alter_table("player_registrations") as batch_op:
        batch_op.drop_column("duplicate_of_player_id")
        batch_op.drop_column("correction_note")
        batch_op.drop_column("registration_link_id")

    op.drop_index("ix_player_registration_links_token", table_name="player_registration_links")
    op.drop_index("ix_player_registration_links_tournament_id", table_name="player_registration_links")
    op.drop_index("ix_player_registration_links_organisation_id", table_name="player_registration_links")
    op.drop_table("player_registration_links")
