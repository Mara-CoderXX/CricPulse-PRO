# CricPulse Pro — Seller Control Centre Guide

The **Seller Control Centre** (`/seller`) is an isolated operational portal for platform owners and authorised seller administrators. Ordinary customer accounts and customer JWTs are rejected on all `/api/seller/*` routes (`401`/`403`).

## 1. Authentication & MFA Setup
- **First-Time Seller Creation (Production):** Run inside backend environment:
  ```bash
  python -c "from app.core.database import SessionLocal; from app.services.bootstrap_seller import create_seller_admin; db=SessionLocal(); create_seller_admin(db, 'owner@example.com', 'seller_owner', 'Platform Owner', 'StrongUniquePass!123')"
  ```
- **Development Credentials (only when `AUTO_SEED_DEMO=True`):** `seller` / `Seller@2026`.
- **Enabling TOTP MFA:** Log into `/seller` -> go to **Global Config & Platform Factory** -> click **Begin MFA Setup**, scan the `otpauth://` URI in Google Authenticator / 1Password / Authy, enter your seller password + 6-digit code, and store the 8 generated one-time recovery codes offline.

## 2. Navigation & Capabilities
1. **Overview:** Customer counts (total, active, trialing, suspended), active/expired subscriptions, edition & add-on distributions, and recent seller audit events (never fabricates payment totals when no payment provider is configured).
2. **Customers:** Create customer organisations, search/filter by edition or status, inspect usage vs limits, soft-suspend or reactivate organisations without deleting customer data, review customer audit logs.
3. **Editions:** Create or edit commercial packages dynamically (`monthly_price_inr`, `annual_price_inr`, `trial_days`, `limits_json`, `feature_keys`) without touching source code.
4. **Feature Catalogue:** Register new modules, configure prerequisite `dependencies_json`, inspect edition/add-on impact before disabling/retiring (`confirm_impact` workflow).
5. **Add-ons:** Create standalone recurring or one-time add-on modules mapped to add-on-eligible features; enforce dependency prerequisites upon granting.
6. **Entitlements & Usage Limits:** Grant/revoke promotional or temporary add-ons, set approved custom feature overrides, configure per-customer `seller_override_limits_json`, or preserve `grandfathered_limits_json` on renewal/plan updates.
7. **Global Config & Platform Factory Settings:** Configure platform defaults (`default_edition_code`, `default_interface_mode`, `maintenance_mode`, `global_banner`), capture/restore **Platform Configuration Snapshots**, and perform MFA + password + confirmation-phrase (`RESET_PLATFORM_DEFAULTS`) factory resets. (Secret keys are rejected.)
8. **Audit Logs:** Immutable `SellerAuditLog` trail across all seller actions (`seller_audit_logs` table).
