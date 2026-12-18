"""editable price tags and match broadcast overlay state

Revision ID: q6e7f8a9b0c1
Revises: p5d6e7f8a9b0
Create Date: 2026-12-19 00:30:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "q6e7f8a9b0c1"
down_revision = "p5d6e7f8a9b0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("editions", sa.Column("price_tag_label", sa.String(length=80), nullable=True))
    op.add_column(
        "editions",
        sa.Column(
            "trial_claim_note",
            sa.String(length=200),
            nullable=False,
            server_default="Provisioned on request via Trial Onboarding / Sales Activation",
        ),
    )
    op.add_column(
        "matches",
        sa.Column("active_overlay", sa.String(length=40), nullable=False, server_default="score_bug"),
    )
    op.add_column(
        "matches",
        sa.Column("overlay_payload_json", sa.JSON(), nullable=False, server_default="{}"),
    )


def downgrade() -> None:
    op.drop_column("matches", "overlay_payload_json")
    op.drop_column("matches", "active_overlay")
    op.drop_column("editions", "trial_claim_note")
    op.drop_column("editions", "price_tag_label")
