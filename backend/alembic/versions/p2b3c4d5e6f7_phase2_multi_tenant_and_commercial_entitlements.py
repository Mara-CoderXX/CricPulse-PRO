"""phase2_multi_tenant_and_commercial_entitlements

Revision ID: p2b3c4d5e6f7
Revises: p1a2b3c4d5e6
Create Date: 2026-12-18 19:20:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "p2b3c4d5e6f7"
down_revision: Union[str, None] = "p1a2b3c4d5e6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "organisations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("slug", sa.String(length=120), nullable=False),
        sa.Column("org_type", sa.String(length=60), nullable=False),
        sa.Column("logo_url", sa.String(length=500), nullable=True),
        sa.Column("location", sa.String(length=200), nullable=True),
        sa.Column("contact_email", sa.String(length=255), nullable=True),
        sa.Column("contact_phone", sa.String(length=30), nullable=True),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("default_interface_mode", sa.String(length=20), nullable=False),
        sa.Column("onboarding_completed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("organisations", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_organisations_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisations_name"), ["name"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisations_slug"), ["slug"], unique=True)
        batch_op.create_index(batch_op.f("ix_organisations_status"), ["status"], unique=False)

    op.create_table(
        "organisation_members",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organisation_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("role_id", sa.Integer(), nullable=False),
        sa.Column("is_default", sa.Boolean(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["organisation_id"], ["organisations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["role_id"], ["roles.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("organisation_id", "user_id", name="uq_org_member"),
    )
    with op.batch_alter_table("organisation_members", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_organisation_members_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_members_organisation_id"), ["organisation_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_members_role_id"), ["role_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_members_user_id"), ["user_id"], unique=False)

    op.create_table(
        "organisation_settings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organisation_id", sa.Integer(), nullable=False),
        sa.Column("interface_mode", sa.String(length=20), nullable=False),
        sa.Column("branding_json", sa.JSON(), nullable=False),
        sa.Column("basic_settings_json", sa.JSON(), nullable=False),
        sa.Column("advanced_settings_json", sa.JSON(), nullable=False),
        sa.Column("factory_config_json", sa.JSON(), nullable=False),
        sa.Column("factory_pin_hash", sa.String(length=255), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["organisation_id"], ["organisations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("organisation_settings", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_organisation_settings_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_settings_organisation_id"), ["organisation_id"], unique=True)

    op.create_table(
        "user_preferences",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("interface_mode", sa.String(length=20), nullable=True),
        sa.Column("theme", sa.String(length=30), nullable=False),
        sa.Column("locale", sa.String(length=20), nullable=False),
        sa.Column("timezone", sa.String(length=60), nullable=False),
        sa.Column("notifications_json", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("user_preferences", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_user_preferences_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_user_preferences_user_id"), ["user_id"], unique=True)

    op.create_table(
        "features",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(length=80), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("category", sa.String(length=60), nullable=False),
        sa.Column("dependencies_json", sa.JSON(), nullable=False),
        sa.Column("config_schema_json", sa.JSON(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("is_addon_eligible", sa.Boolean(), nullable=False),
        sa.Column("is_retired", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("features", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_features_category"), ["category"], unique=False)
        batch_op.create_index(batch_op.f("ix_features_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_features_is_active"), ["is_active"], unique=False)
        batch_op.create_index(batch_op.f("ix_features_key"), ["key"], unique=True)

    op.create_table(
        "editions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=60), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("customer_description", sa.Text(), nullable=False),
        sa.Column("monthly_price_inr", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("annual_price_inr", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("trial_days", sa.Integer(), nullable=False),
        sa.Column("trial_enabled", sa.Boolean(), nullable=False),
        sa.Column("is_active_for_purchase", sa.Boolean(), nullable=False),
        sa.Column("support_level", sa.String(length=60), nullable=False),
        sa.Column("storage_limit_mb", sa.Integer(), nullable=False),
        sa.Column("limits_json", sa.JSON(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("editions", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_editions_code"), ["code"], unique=True)
        batch_op.create_index(batch_op.f("ix_editions_id"), ["id"], unique=False)

    op.create_table(
        "edition_features",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("edition_id", sa.Integer(), nullable=False),
        sa.Column("feature_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["edition_id"], ["editions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["feature_id"], ["features.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("edition_id", "feature_id", name="uq_edition_feature"),
    )
    with op.batch_alter_table("edition_features", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_edition_features_edition_id"), ["edition_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_edition_features_feature_id"), ["feature_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_edition_features_id"), ["id"], unique=False)

    op.create_table(
        "addons",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=80), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("monthly_price_inr", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("annual_price_inr", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("one_time_price_inr", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("billing_type", sa.String(length=30), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("dependencies_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("addons", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_addons_code"), ["code"], unique=True)
        batch_op.create_index(batch_op.f("ix_addons_id"), ["id"], unique=False)

    op.create_table(
        "addon_features",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("addon_id", sa.Integer(), nullable=False),
        sa.Column("feature_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["addon_id"], ["addons.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["feature_id"], ["features.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("addon_id", "feature_id", name="uq_addon_feature"),
    )
    with op.batch_alter_table("addon_features", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_addon_features_addon_id"), ["addon_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_addon_features_feature_id"), ["feature_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_addon_features_id"), ["id"], unique=False)

    op.create_table(
        "organisation_subscriptions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organisation_id", sa.Integer(), nullable=False),
        sa.Column("edition_id", sa.Integer(), nullable=False),
        sa.Column("billing_cycle", sa.String(length=30), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("grace_ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("grandfathered_limits_json", sa.JSON(), nullable=False),
        sa.Column("seller_override_limits_json", sa.JSON(), nullable=False),
        sa.Column("license_id", sa.Integer(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["edition_id"], ["editions.id"]),
        sa.ForeignKeyConstraint(["license_id"], ["subscription_licenses.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["organisation_id"], ["organisations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("organisation_subscriptions", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_organisation_subscriptions_edition_id"), ["edition_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_subscriptions_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_subscriptions_organisation_id"), ["organisation_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_subscriptions_status"), ["status"], unique=False)

    op.create_table(
        "organisation_addons",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organisation_id", sa.Integer(), nullable=False),
        sa.Column("addon_id", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(length=30), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("granted_by_seller_id", sa.Integer(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["addon_id"], ["addons.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["organisation_id"], ["organisations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("organisation_addons", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_organisation_addons_addon_id"), ["addon_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_addons_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_addons_organisation_id"), ["organisation_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_organisation_addons_status"), ["status"], unique=False)

    op.create_table(
        "custom_entitlements",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organisation_id", sa.Integer(), nullable=False),
        sa.Column("feature_id", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_by_seller_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["feature_id"], ["features.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["organisation_id"], ["organisations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("custom_entitlements", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_custom_entitlements_feature_id"), ["feature_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_custom_entitlements_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_custom_entitlements_organisation_id"), ["organisation_id"], unique=False)

    op.create_table(
        "usage_counters",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organisation_id", sa.Integer(), nullable=False),
        sa.Column("metric_key", sa.String(length=60), nullable=False),
        sa.Column("current_value", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["organisation_id"], ["organisations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("organisation_id", "metric_key", name="uq_org_usage_metric"),
    )
    with op.batch_alter_table("usage_counters", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_usage_counters_id"), ["id"], unique=False)
        batch_op.create_index(batch_op.f("ix_usage_counters_metric_key"), ["metric_key"], unique=False)
        batch_op.create_index(batch_op.f("ix_usage_counters_organisation_id"), ["organisation_id"], unique=False)

    with op.batch_alter_table("tournaments", schema=None) as batch_op:
        batch_op.add_column(sa.Column("organisation_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("is_public", sa.Boolean(), nullable=False, server_default=sa.true()))
        batch_op.add_column(sa.Column("tournament_format", sa.String(length=40), nullable=False, server_default="T20"))
        batch_op.create_index(batch_op.f("ix_tournaments_organisation_id"), ["organisation_id"], unique=False)
        batch_op.create_foreign_key("fk_tournaments_org", "organisations", ["organisation_id"], ["id"], ondelete="CASCADE")

    with op.batch_alter_table("subscription_licenses", schema=None) as batch_op:
        batch_op.add_column(sa.Column("organisation_id", sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f("ix_subscription_licenses_organisation_id"), ["organisation_id"], unique=False)
        batch_op.create_foreign_key("fk_sub_licenses_org", "organisations", ["organisation_id"], ["id"], ondelete="SET NULL")

    with op.batch_alter_table("notifications", schema=None) as batch_op:
        batch_op.add_column(sa.Column("organisation_id", sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f("ix_notifications_organisation_id"), ["organisation_id"], unique=False)
        batch_op.create_foreign_key("fk_notifications_org", "organisations", ["organisation_id"], ["id"], ondelete="CASCADE")

    with op.batch_alter_table("audit_logs", schema=None) as batch_op:
        batch_op.add_column(sa.Column("organisation_id", sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f("ix_audit_logs_organisation_id"), ["organisation_id"], unique=False)
        batch_op.create_foreign_key("fk_audit_logs_org", "organisations", ["organisation_id"], ["id"], ondelete="SET NULL")


def downgrade() -> None:
    with op.batch_alter_table("audit_logs", schema=None) as batch_op:
        batch_op.drop_constraint("fk_audit_logs_org", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_audit_logs_organisation_id"))
        batch_op.drop_column("organisation_id")

    with op.batch_alter_table("notifications", schema=None) as batch_op:
        batch_op.drop_constraint("fk_notifications_org", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_notifications_organisation_id"))
        batch_op.drop_column("organisation_id")

    with op.batch_alter_table("subscription_licenses", schema=None) as batch_op:
        batch_op.drop_constraint("fk_sub_licenses_org", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_subscription_licenses_organisation_id"))
        batch_op.drop_column("organisation_id")

    with op.batch_alter_table("tournaments", schema=None) as batch_op:
        batch_op.drop_constraint("fk_tournaments_org", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_tournaments_organisation_id"))
        batch_op.drop_column("tournament_format")
        batch_op.drop_column("is_public")
        batch_op.drop_column("organisation_id")

    for tbl in (
        "usage_counters",
        "custom_entitlements",
        "organisation_addons",
        "organisation_subscriptions",
        "addon_features",
        "addons",
        "edition_features",
        "editions",
        "features",
        "user_preferences",
        "organisation_settings",
        "organisation_members",
        "organisations",
    ):
        op.drop_table(tbl)
