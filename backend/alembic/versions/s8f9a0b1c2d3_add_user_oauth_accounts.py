"""add user_oauth_accounts table for external OAuth sign-in linking

Revision ID: s8f9a0b1c2d3
Revises: r7f8a9b0c1d2
Create Date: 2026-12-19 04:30:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "s8f9a0b1c2d3"
down_revision = "r7f8a9b0c1d2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_oauth_accounts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("provider", sa.String(length=40), nullable=False),
        sa.Column("provider_subject", sa.String(length=255), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("provider", "provider_subject", name="uq_oauth_provider_subject"),
    )
    op.create_index("ix_user_oauth_accounts_id", "user_oauth_accounts", ["id"])
    op.create_index("ix_user_oauth_accounts_user_id", "user_oauth_accounts", ["user_id"])
    op.create_index("ix_user_oauth_accounts_provider", "user_oauth_accounts", ["provider"])
    op.create_index("ix_user_oauth_accounts_provider_subject", "user_oauth_accounts", ["provider_subject"])


def downgrade() -> None:
    op.drop_index("ix_user_oauth_accounts_provider_subject", table_name="user_oauth_accounts")
    op.drop_index("ix_user_oauth_accounts_provider", table_name="user_oauth_accounts")
    op.drop_index("ix_user_oauth_accounts_user_id", table_name="user_oauth_accounts")
    op.drop_index("ix_user_oauth_accounts_id", table_name="user_oauth_accounts")
    op.drop_table("user_oauth_accounts")
