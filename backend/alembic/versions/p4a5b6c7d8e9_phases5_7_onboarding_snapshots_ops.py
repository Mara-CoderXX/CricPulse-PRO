"""Phases 5-7: onboarding progress, configuration snapshots, sponsorships & finance

Revision ID: p4a5b6c7d8e9
Revises: p3c4d5e6f7a8
Create Date: 2026-12-18 19:10:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "p4a5b6c7d8e9"
down_revision = "p3c4d5e6f7a8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "onboarding_progress",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("current_step", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("completed_steps_json", sa.JSON(), nullable=False),
        sa.Column("draft_data_json", sa.JSON(), nullable=False),
        sa.Column("is_completed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("organisation_id", name="uq_onboarding_org"),
    )
    op.create_index("ix_onboarding_progress_organisation_id", "onboarding_progress", ["organisation_id"])

    op.create_table(
        "configuration_snapshots",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("snapshot_uid", sa.String(length=36), nullable=False),
        sa.Column("scope", sa.String(length=20), nullable=False, server_default="customer"),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=True),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("config_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("schema_version", sa.String(length=32), nullable=False, server_default="1.0"),
        sa.Column("data_json", sa.JSON(), nullable=False),
        sa.Column("change_summary", sa.Text(), nullable=True),
        sa.Column("is_auto_pre_restore", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_by_seller_id", sa.Integer(), sa.ForeignKey("seller_admins.id"), nullable=True),
        sa.Column("created_by_label", sa.String(length=120), nullable=False, server_default="System"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("snapshot_uid", name="uq_snapshot_uid"),
    )
    op.create_index("ix_configuration_snapshots_scope", "configuration_snapshots", ["scope"])
    op.create_index("ix_configuration_snapshots_organisation_id", "configuration_snapshots", ["organisation_id"])

    op.create_table(
        "sponsors",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tournament_id", sa.Integer(), sa.ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("tier", sa.String(length=40), nullable=False, server_default="associate"),
        sa.Column("logo_url", sa.String(length=500), nullable=True),
        sa.Column("website_url", sa.String(length=500), nullable=True),
        sa.Column("contact_name", sa.String(length=120), nullable=True),
        sa.Column("contact_email", sa.String(length=255), nullable=True),
        sa.Column("amount_paise", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sponsors_organisation_id", "sponsors", ["organisation_id"])
    op.create_index("ix_sponsors_tournament_id", "sponsors", ["tournament_id"])

    op.create_table(
        "sponsor_placements",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sponsor_id", sa.Integer(), sa.ForeignKey("sponsors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("slot", sa.String(length=60), nullable=False),
        sa.Column("impressions_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sponsor_placements_organisation_id", "sponsor_placements", ["organisation_id"])
    op.create_index("ix_sponsor_placements_sponsor_id", "sponsor_placements", ["sponsor_id"])

    op.create_table(
        "tournament_financial_entries",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tournament_id", sa.Integer(), sa.ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("entry_type", sa.String(length=20), nullable=False),
        sa.Column("category", sa.String(length=60), nullable=False, server_default="other"),
        sa.Column("description", sa.String(length=300), nullable=False),
        sa.Column("amount_paise", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("reference_no", sa.String(length=100), nullable=True),
        sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_tournament_financial_entries_organisation_id", "tournament_financial_entries", ["organisation_id"])
    op.create_index("ix_tournament_financial_entries_tournament_id", "tournament_financial_entries", ["tournament_id"])


def downgrade() -> None:
    op.drop_index("ix_tournament_financial_entries_tournament_id", table_name="tournament_financial_entries")
    op.drop_index("ix_tournament_financial_entries_organisation_id", table_name="tournament_financial_entries")
    op.drop_table("tournament_financial_entries")
    op.drop_index("ix_sponsor_placements_sponsor_id", table_name="sponsor_placements")
    op.drop_index("ix_sponsor_placements_organisation_id", table_name="sponsor_placements")
    op.drop_table("sponsor_placements")
    op.drop_index("ix_sponsors_tournament_id", table_name="sponsors")
    op.drop_index("ix_sponsors_organisation_id", table_name="sponsors")
    op.drop_table("sponsors")
    op.drop_index("ix_configuration_snapshots_organisation_id", table_name="configuration_snapshots")
    op.drop_index("ix_configuration_snapshots_scope", table_name="configuration_snapshots")
    op.drop_table("configuration_snapshots")
    op.drop_index("ix_onboarding_progress_organisation_id", table_name="onboarding_progress")
    op.drop_table("onboarding_progress")
