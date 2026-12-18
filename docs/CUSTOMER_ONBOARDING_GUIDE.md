# CricPulse Pro — Customer Onboarding & Modes Guide

## 1. Guided Setup Wizard (`/onboarding`)
First-time organisation administrators with `onboarding_completed = false` are automatically routed to `/onboarding` after login and can revisit `/onboarding` anytime from **Workspace & Settings**.

### Steps
1. **Welcome:** Overview of Simple -> Advanced -> Professional progression.
2. **Organisation Profile:** Organisation name, type (club, school, academy, district, federation, commercial league), city/location, email, and phone.
3. **Tournament Requirements:** Optional initial tournament name, match format (`T10`, `T20`, `ODI`), expected team/player counts (checked live against plan limits with non-blocking upgrade advisories), and auction/scoring flags.
4. **Interface Preference:** Select **Simple** (recommended default), **Advanced**, or **Professional**.
5. **Edition & Add-ons:** Inspect current active edition, enabled features, and optional add-ons without automatic billing.
6. **Rules Setup:** Purse budget & squad limits (hides granular bid-increment options in Simple Mode).
7. **Team Invitations:** Optionally queue staff invitations mapped directly to platform RBAC roles (`org_admin`, `tournament_admin`, `auctioneer`, `auction_operator`, `registration_manager`, `scorer`, `broadcast_operator`, `team`, `player`, `viewer`), or skip.
8. **Summary & Launch:** Saves organisation profile, applies mode, creates optional initial tournament + staff accounts, and marks onboarding complete.

Progress is autosaved after every step via `PUT /api/onboarding/step` so users can leave and resume safely.

## 2. Interface Modes vs Entitlements vs Permissions
CricPulse enforces a strict separation across three independent axes:
- **Commercial Entitlements** (`organisations` + `organisation_subscriptions` + `organisation_addons`): What the customer organisation purchased (enforced server-side).
- **RBAC Permissions** (`roles` + `permissions`): What an individual user is allowed to perform (enforced server-side).
- **Interface Mode** (`simple` / `advanced` / `professional`): Controls UI density and navigation visibility. Switching to Professional Mode never unlocks unpurchased modules or admin routes. A one-click **Return to Simple Mode** bar is always available when using Advanced or Professional modes.
