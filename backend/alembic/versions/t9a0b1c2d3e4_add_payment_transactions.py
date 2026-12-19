"""add payment_transactions table for Razorpay and Stripe billing

Revision ID: t9a0b1c2d3e4
Revises: s8f9a0b1c2d3
Create Date: 2026-12-19 05:50:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "t9a0b1c2d3e4"
down_revision = "s8f9a0b1c2d3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "payment_transactions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("transaction_uid", sa.String(length=64), nullable=False),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="SET NULL"), nullable=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("purchase_type", sa.String(length=30), nullable=False, server_default="edition"),
        sa.Column("edition_id", sa.Integer(), sa.ForeignKey("editions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("addon_id", sa.Integer(), sa.ForeignKey("addons.id", ondelete="SET NULL"), nullable=True),
        sa.Column("billing_cycle", sa.String(length=30), nullable=False, server_default="monthly"),
        sa.Column("provider", sa.String(length=30), nullable=False, server_default="razorpay"),
        sa.Column("currency", sa.String(length=10), nullable=False, server_default="INR"),
        sa.Column("amount_paise", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("provider_order_id", sa.String(length=120), nullable=True),
        sa.Column("provider_payment_id", sa.String(length=120), nullable=True),
        sa.Column("provider_signature", sa.String(length=256), nullable=True),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="created"),
        sa.Column("buyer_name", sa.String(length=150), nullable=True),
        sa.Column("buyer_email", sa.String(length=255), nullable=True),
        sa.Column("organisation_name", sa.String(length=200), nullable=True),
        sa.Column("org_type", sa.String(length=60), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_payment_transactions_id", "payment_transactions", ["id"])
    op.create_index("ix_payment_transactions_transaction_uid", "payment_transactions", ["transaction_uid"], unique=True)
    op.create_index("ix_payment_transactions_organisation_id", "payment_transactions", ["organisation_id"])
    op.create_index("ix_payment_transactions_user_id", "payment_transactions", ["user_id"])
    op.create_index("ix_payment_transactions_provider_order_id", "payment_transactions", ["provider_order_id"])
    op.create_index("ix_payment_transactions_provider_payment_id", "payment_transactions", ["provider_payment_id"], unique=True)
    op.create_index("ix_payment_transactions_status", "payment_transactions", ["status"])


def downgrade() -> None:
    op.drop_index("ix_payment_transactions_status", table_name="payment_transactions")
    op.drop_index("ix_payment_transactions_provider_payment_id", table_name="payment_transactions")
    op.drop_index("ix_payment_transactions_provider_order_id", table_name="payment_transactions")
    op.drop_index("ix_payment_transactions_user_id", table_name="payment_transactions")
    op.drop_index("ix_payment_transactions_organisation_id", table_name="payment_transactions")
    op.drop_index("ix_payment_transactions_transaction_uid", table_name="payment_transactions")
    op.drop_index("ix_payment_transactions_id", table_name="payment_transactions")
    op.drop_table("payment_transactions")
