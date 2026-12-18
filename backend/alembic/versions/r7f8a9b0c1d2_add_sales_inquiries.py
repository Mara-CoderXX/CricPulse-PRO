"""add sales_inquiries inbox table for seller portal

Revision ID: r7f8a9b0c1d2
Revises: q6e7f8a9b0c1
Create Date: 2026-12-19 02:10:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "r7f8a9b0c1d2"
down_revision = "q6e7f8a9b0c1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sales_inquiries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("reference_id", sa.String(length=40), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("organisation_name", sa.String(length=180), nullable=False),
        sa.Column("organisation_type", sa.String(length=60), nullable=False, server_default="local_organiser"),
        sa.Column("interested_package", sa.String(length=80), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="new"),
        sa.Column("handled_by_seller_id", sa.Integer(), sa.ForeignKey("seller_admins.id", ondelete="SET NULL"), nullable=True),
        sa.Column("handled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sales_inquiries_id", "sales_inquiries", ["id"])
    op.create_index("ix_sales_inquiries_reference_id", "sales_inquiries", ["reference_id"], unique=True)
    op.create_index("ix_sales_inquiries_email", "sales_inquiries", ["email"])
    op.create_index("ix_sales_inquiries_status", "sales_inquiries", ["status"])
    op.create_index("ix_sales_inquiries_created_at", "sales_inquiries", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_sales_inquiries_created_at", table_name="sales_inquiries")
    op.drop_index("ix_sales_inquiries_status", table_name="sales_inquiries")
    op.drop_index("ix_sales_inquiries_email", table_name="sales_inquiries")
    op.drop_index("ix_sales_inquiries_reference_id", table_name="sales_inquiries")
    op.drop_index("ix_sales_inquiries_id", table_name="sales_inquiries")
    op.drop_table("sales_inquiries")
