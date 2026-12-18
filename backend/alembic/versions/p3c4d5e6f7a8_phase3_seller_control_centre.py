"""phase3_seller_control_centre

Revision ID: p3c4d5e6f7a8
Revises: p2b3c4d5e6f7
Create Date: 2026-12-18 19:45:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "p3c4d5e6f7a8"
down_revision: Union[str, None] = "p2b3c4d5e6f7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "seller_admins",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("username", sa.String(length=100), nullable=False),
        sa.Column("full_name", sa.String(length=150), nullable=False),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("mfa_enabled", sa.Boolean(), nullable=False),
        sa.Column("mfa_secret", sa.String(length=128), nullable=True),
        sa.Column("mfa_recovery_hashes_json", sa.JSON(), nullable=False),
        sa.Column("failed_attempts", sa.Integer(), nullable=False),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("seller_admins", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_seller_admins_email"), ["email"], unique=True)
        batch_op.create_index(batch_op.f("ix_seller_admins_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_admins_username"), ["username"], unique=True)

    op.create_table(
        "seller_sessions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("seller_id", sa.Integer(), nullable=False),
        sa.Column("jti", sa.String(length=100), nullable=False),
        sa.Column("refresh_jti_hash", sa.String(length=128), nullable=True),
        sa.Column("mfa_verified", sa.Boolean(), nullable=False),
        sa.Column("is_revoked", sa.Boolean(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ip_address", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["seller_id"], ["seller_admins.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("seller_sessions", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_seller_sessions_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_sessions_jti"), ["jti"], unique=True)
        batch_op.create_index(batch_op.f("ix_seller_sessions_refresh_jti_hash"), ["refresh_jti_hash"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_sessions_seller_id"), ["seller_id"], unique=False)

    op.create_table(
        "seller_audit_logs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("seller_id", sa.Integer(), nullable=True),
        sa.Column("target_organisation_id", sa.Integer(), nullable=True),
        sa.Column("action", sa.String(length=100), nullable=False),
        sa.Column("entity_type", sa.String(length=60), nullable=False),
        sa.Column("entity_id", sa.String(length=80), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=False),
        sa.Column("ip_address", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["seller_id"], ["seller_admins.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["target_organisation_id"], ["organisations.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("seller_audit_logs", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_seller_audit_logs_action"), ["action"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_audit_logs_created_at"), ["created_at"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_audit_logs_entity_type"), ["entity_type"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_audit_logs_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_audit_logs_seller_id"), ["seller_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_seller_audit_logs_target_organisation_id"), ["target_organisation_id"], unique=False)

    op.create_table(
        "global_configs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(length=100), nullable=False),
        sa.Column("value_json", sa.JSON(), nullable=False),
        sa.Column("is_sensitive", sa.Boolean(), nullable=False),
        sa.Column("updated_by_seller_id", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["updated_by_seller_id"], ["seller_admins.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("global_configs", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_global_configs_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_global_configs_key"), ["key"], unique=True)


def downgrade() -> None:
    op.drop_table("global_configs")
    op.drop_table("seller_audit_logs")
    op.drop_table("seller_sessions")
    op.drop_table("seller_admins")
