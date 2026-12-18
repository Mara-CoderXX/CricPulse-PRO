from typing import Dict, List, Set, Tuple
from sqlalchemy.orm import Session

from app.models.commercial import Addon, AddonFeature, Edition, EditionFeature, Feature


INITIAL_FEATURES = [
    {
        "key": "core_tournament",
        "name": "Core Tournament Management",
        "description": "Create and run cricket tournaments, basic fixtures, results, and public tournament pages.",
        "category": "core",
        "dependencies_json": [],
        "is_addon_eligible": False,
    },
    {
        "key": "team_management",
        "name": "Team Management",
        "description": "Manage teams, squads, logos, and team approvals.",
        "category": "core",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": False,
    },
    {
        "key": "player_management",
        "name": "Player Management",
        "description": "Manage player profiles, approvals, manual assignments, and CSV imports.",
        "category": "core",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": False,
    },
    {
        "key": "player_registration",
        "name": "Player Registration",
        "description": "Self-service player and team registration portals with verification codes and QR passes.",
        "category": "registrations",
        "dependencies_json": ["player_management"],
        "is_addon_eligible": True,
    },
    {
        "key": "auction_engine",
        "name": "Auction Engine",
        "description": "Real-time player auction with purse validation, bidding queue, sold/unsold, and undo.",
        "category": "auction",
        "dependencies_json": ["team_management", "player_management"],
        "is_addon_eligible": True,
    },
    {
        "key": "advanced_auction",
        "name": "Advanced Auction",
        "description": "Tiered bid increments, RTM rules, bidder nominations, and advanced auction intelligence.",
        "category": "auction",
        "dependencies_json": ["auction_engine"],
        "is_addon_eligible": True,
    },
    {
        "key": "live_scoring",
        "name": "Live Scoring & Points Table",
        "description": "Live match scoring, points table, NRR calculation, and match results.",
        "category": "matches",
        "dependencies_json": ["core_tournament", "team_management"],
        "is_addon_eligible": True,
    },
    {
        "key": "advanced_scoring",
        "name": "Advanced Scoring",
        "description": "Ball-by-ball scorer with extras, strike rotation, undo, and detailed innings scorecards.",
        "category": "matches",
        "dependencies_json": ["live_scoring"],
        "is_addon_eligible": True,
    },
    {
        "key": "commentary",
        "name": "Live Commentary",
        "description": "Automated and custom ball-by-ball live match commentary streams.",
        "category": "matches",
        "dependencies_json": ["live_scoring"],
        "is_addon_eligible": True,
    },
    {
        "key": "player_analytics",
        "name": "Player Analytics",
        "description": "Structured player batting, bowling, and auction value analytics derived from match data.",
        "category": "analytics",
        "dependencies_json": ["live_scoring", "player_management"],
        "is_addon_eligible": True,
    },
    {
        "key": "broadcast_studio",
        "name": "Broadcast Studio",
        "description": "Built-in 16:9 camera & backdrop compositor, local recording, and RTMP streaming relay.",
        "category": "broadcast",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": True,
    },
    {
        "key": "obs_integration",
        "name": "OBS Integration",
        "description": "Transparent 16:9 WebSocket browser source overlays for OBS Studio and external switchers.",
        "category": "broadcast",
        "dependencies_json": ["broadcast_studio"],
        "is_addon_eligible": True,
    },
    {
        "key": "sponsor_manager",
        "name": "Sponsor Manager",
        "description": "Sponsor profiles, logos, advertising placement slots, and visibility tracking.",
        "category": "commercial",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": True,
    },
    {
        "key": "financial_suite",
        "name": "Financial Suite",
        "description": "Tournament budgets, income/expense ledgers, sponsorship tracking, and financial exports.",
        "category": "finance",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": True,
    },
    {
        "key": "advanced_reports",
        "name": "Advanced Reports",
        "description": "Detailed auction spending breakdowns, team reports, audit trails, and CSV/JSON exports.",
        "category": "analytics",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": True,
    },
    {
        "key": "multi_tournament",
        "name": "Multi-Tournament Management",
        "description": "Operate multiple concurrent competitions and seasons under one organisation.",
        "category": "enterprise",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": True,
    },
    {
        "key": "api_integrations",
        "name": "API and Integrations",
        "description": "Webhook/API access, transactional email integrations, and external system connectors.",
        "category": "integrations",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": True,
    },
    {
        "key": "federation_management",
        "name": "Federation Management",
        "description": "Multi-organisation administration, centralised reporting, and venue hierarchies.",
        "category": "enterprise",
        "dependencies_json": ["multi_tournament"],
        "is_addon_eligible": True,
    },
    {
        "key": "advanced_admin",
        "name": "Advanced Administration",
        "description": "Granular operational roles, permission hierarchies, custom branding, and factory diagnostics.",
        "category": "administration",
        "dependencies_json": ["core_tournament"],
        "is_addon_eligible": True,
    },
]

INITIAL_EDITIONS = [
    {
        "code": "starter",
        "name": "CricPulse Starter",
        "description": "Simple guided tournament operations for village clubs, schools, and local academies.",
        "customer_description": "Everything needed to run a local cricket tournament cleanly without complexity.",
        "monthly_price_inr": 1999,
        "annual_price_inr": 19990,
        "trial_days": 14,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "community",
        "storage_limit_mb": 250,
        "sort_order": 1,
        "limits_json": {
            "max_active_tournaments": 1,
            "max_total_tournaments": 3,
            "max_teams_per_tournament": 8,
            "max_players_per_tournament": 120,
            "max_users": 10,
            "max_storage_mb": 250,
            "max_concurrent_matches": 1,
            "max_broadcast_sessions": 0,
            "api_rate_limit": 60,
        },
        "features": [
            "core_tournament",
            "team_management",
            "player_management",
            "player_registration",
            "auction_engine",
            "live_scoring",
        ],
    },
    {
        "code": "league",
        "name": "CricPulse League",
        "description": "Growing cricket leagues, district tournaments, and multi-team competitions.",
        "customer_description": "Advanced auctions, live ball-by-ball commentary, player analytics, and custom branding.",
        "monthly_price_inr": 5999,
        "annual_price_inr": 59990,
        "trial_days": 14,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "priority_email",
        "storage_limit_mb": 1024,
        "sort_order": 2,
        "limits_json": {
            "max_active_tournaments": 5,
            "max_total_tournaments": 20,
            "max_teams_per_tournament": 20,
            "max_players_per_tournament": 500,
            "max_users": 50,
            "max_storage_mb": 1024,
            "max_concurrent_matches": 4,
            "max_broadcast_sessions": 0,
            "api_rate_limit": 240,
        },
        "features": [
            "core_tournament",
            "team_management",
            "player_management",
            "player_registration",
            "auction_engine",
            "advanced_auction",
            "live_scoring",
            "advanced_scoring",
            "commentary",
            "player_analytics",
            "multi_tournament",
            "advanced_admin",
        ],
    },
    {
        "code": "professional",
        "name": "CricPulse Professional",
        "description": "Commercial tournament operators, pro leagues, and large franchise organisers.",
        "customer_description": "Full Broadcast Studio, OBS overlays, sponsorships, tournament finance, and detailed audit trails.",
        "monthly_price_inr": 14999,
        "annual_price_inr": 149990,
        "trial_days": 14,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "dedicated_onboarding",
        "storage_limit_mb": 5120,
        "sort_order": 3,
        "limits_json": {
            "max_active_tournaments": 15,
            "max_total_tournaments": 100,
            "max_teams_per_tournament": 32,
            "max_players_per_tournament": 1500,
            "max_users": 200,
            "max_storage_mb": 5120,
            "max_concurrent_matches": 10,
            "max_broadcast_sessions": 2,
            "api_rate_limit": 600,
        },
        "features": [
            "core_tournament",
            "team_management",
            "player_management",
            "player_registration",
            "auction_engine",
            "advanced_auction",
            "live_scoring",
            "advanced_scoring",
            "commentary",
            "player_analytics",
            "broadcast_studio",
            "obs_integration",
            "sponsor_manager",
            "financial_suite",
            "advanced_reports",
            "multi_tournament",
            "advanced_admin",
        ],
    },
    {
        "code": "enterprise",
        "name": "CricPulse Enterprise",
        "description": "Cricket federations, national & international bodies, and multi-competition operators.",
        "customer_description": "Federation administration, multi-organisation control, API integrations, and unlimited scale.",
        "monthly_price_inr": 39999,
        "annual_price_inr": 399990,
        "trial_days": 30,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "24x7_sla",
        "storage_limit_mb": 51200,
        "sort_order": 4,
        "limits_json": {
            "max_active_tournaments": 250,
            "max_total_tournaments": 1000,
            "max_teams_per_tournament": 128,
            "max_players_per_tournament": 10000,
            "max_users": 2000,
            "max_storage_mb": 51200,
            "max_concurrent_matches": 50,
            "max_broadcast_sessions": 10,
            "api_rate_limit": 3000,
        },
        "features": [f["key"] for f in INITIAL_FEATURES],
    },
    {
        "code": "bidding_only",
        "name": "Bidding Suite Only",
        "description": "Standalone player auction, team registration, purse validation, and auction reports without match management.",
        "customer_description": "Run a complete live player auction and squad management without paying for match scoring or broadcasting.",
        "monthly_price_inr": 1499,
        "annual_price_inr": 14990,
        "trial_days": 14,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "community",
        "storage_limit_mb": 250,
        "sort_order": 5,
        "limits_json": {
            "max_active_tournaments": 2,
            "max_total_tournaments": 5,
            "max_teams_per_tournament": 16,
            "max_players_per_tournament": 300,
            "max_users": 20,
            "max_storage_mb": 250,
            "max_concurrent_matches": 0,
            "max_broadcast_sessions": 0,
            "api_rate_limit": 120,
        },
        "features": [
            "core_tournament",
            "team_management",
            "player_management",
            "player_registration",
            "auction_engine",
            "advanced_reports",
        ],
    },
    {
        "code": "bidding_broadcast",
        "name": "Bidding + Broadcasting",
        "description": "Complete auction engine paired with adaptive Broadcast Studio & OBS overlays (no match management required).",
        "customer_description": "Stream your live player auction with Broadcast Studio, player cards, purse tickers, and OBS graphics.",
        "monthly_price_inr": 4999,
        "annual_price_inr": 49990,
        "trial_days": 14,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "priority_email",
        "storage_limit_mb": 1024,
        "sort_order": 6,
        "limits_json": {
            "max_active_tournaments": 3,
            "max_total_tournaments": 10,
            "max_teams_per_tournament": 20,
            "max_players_per_tournament": 500,
            "max_users": 30,
            "max_storage_mb": 1024,
            "max_concurrent_matches": 0,
            "max_broadcast_sessions": 2,
            "api_rate_limit": 240,
        },
        "features": [
            "core_tournament",
            "team_management",
            "player_management",
            "player_registration",
            "auction_engine",
            "advanced_auction",
            "broadcast_studio",
            "obs_integration",
            "advanced_reports",
        ],
    },
    {
        "code": "match_only",
        "name": "Match Management Only",
        "description": "Standalone fixtures, ball-by-ball live scoring, commentary, scorecards, and points table without auction engine.",
        "customer_description": "Operate matches, fixtures, live scoring, commentary, and points tables using manual or imported rosters.",
        "monthly_price_inr": 1999,
        "annual_price_inr": 19990,
        "trial_days": 14,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "priority_email",
        "storage_limit_mb": 512,
        "sort_order": 7,
        "limits_json": {
            "max_active_tournaments": 3,
            "max_total_tournaments": 10,
            "max_teams_per_tournament": 20,
            "max_players_per_tournament": 400,
            "max_users": 25,
            "max_storage_mb": 512,
            "max_concurrent_matches": 4,
            "max_broadcast_sessions": 0,
            "api_rate_limit": 180,
        },
        "features": [
            "core_tournament",
            "team_management",
            "player_management",
            "live_scoring",
            "advanced_scoring",
            "commentary",
            "player_analytics",
            "advanced_reports",
        ],
    },
    {
        "code": "match_broadcast",
        "name": "Match Management + Broadcasting",
        "description": "Match operations & scoring paired with outdoor pitch-adaptive Broadcast Studio and OBS score bugs.",
        "customer_description": "Broadcast live cricket matches with adaptive ground/network bitrates, sunlight-contrast score bugs, and OBS feeds.",
        "monthly_price_inr": 5499,
        "annual_price_inr": 54990,
        "trial_days": 14,
        "trial_enabled": True,
        "is_active_for_purchase": True,
        "support_level": "priority_email",
        "storage_limit_mb": 2048,
        "sort_order": 8,
        "limits_json": {
            "max_active_tournaments": 5,
            "max_total_tournaments": 15,
            "max_teams_per_tournament": 24,
            "max_players_per_tournament": 600,
            "max_users": 40,
            "max_storage_mb": 2048,
            "max_concurrent_matches": 5,
            "max_broadcast_sessions": 2,
            "api_rate_limit": 300,
        },
        "features": [
            "core_tournament",
            "team_management",
            "player_management",
            "live_scoring",
            "advanced_scoring",
            "commentary",
            "player_analytics",
            "broadcast_studio",
            "obs_integration",
            "advanced_reports",
        ],
    },
]

INITIAL_ADDONS = [
    {
        "code": "addon_broadcast_studio",
        "name": "Broadcast Studio Pack",
        "description": "Unlock built-in 16:9 camera compositor, local recording, and YouTube/Instagram RTMP live streaming.",
        "monthly_price_inr": 3999,
        "annual_price_inr": 39990,
        "one_time_price_inr": 9999,
        "billing_type": "recurring",
        "dependencies_json": ["core_tournament"],
        "features": ["broadcast_studio"],
    },
    {
        "code": "addon_obs_integration",
        "name": "OBS Studio Overlays Pack",
        "description": "Transparent 1920x1080 WebSocket browser sources for OBS Studio (requires Broadcast Studio).",
        "monthly_price_inr": 1999,
        "annual_price_inr": 19990,
        "one_time_price_inr": 4999,
        "billing_type": "recurring",
        "dependencies_json": ["broadcast_studio"],
        "features": ["obs_integration"],
    },
    {
        "code": "addon_advanced_scoring",
        "name": "Advanced Scoring & Commentary",
        "description": "Ball-by-ball live scorer with automated & custom commentary feeds.",
        "monthly_price_inr": 1499,
        "annual_price_inr": 14990,
        "one_time_price_inr": 3999,
        "billing_type": "recurring",
        "dependencies_json": ["live_scoring"],
        "features": ["advanced_scoring", "commentary"],
    },
    {
        "code": "addon_player_analytics",
        "name": "Player Analytics Suite",
        "description": "Match-derived batting, bowling, and auction valuation analytics.",
        "monthly_price_inr": 1499,
        "annual_price_inr": 14990,
        "one_time_price_inr": 3999,
        "billing_type": "recurring",
        "dependencies_json": ["live_scoring", "player_management"],
        "features": ["player_analytics"],
    },
    {
        "code": "addon_financial_suite",
        "name": "Financial & Sponsor Suite",
        "description": "Tournament budgets, income/expense tracking, sponsor placements, and advanced reports.",
        "monthly_price_inr": 2499,
        "annual_price_inr": 24990,
        "one_time_price_inr": 6999,
        "billing_type": "recurring",
        "dependencies_json": ["core_tournament"],
        "features": ["financial_suite", "sponsor_manager", "advanced_reports"],
    },
    {
        "code": "addon_advanced_auction",
        "name": "Advanced Auction Intelligence",
        "description": "Tiered increments, RTM support, multi-bidder management, and extended auction controls.",
        "monthly_price_inr": 1999,
        "annual_price_inr": 19990,
        "one_time_price_inr": 4999,
        "billing_type": "recurring",
        "dependencies_json": ["auction_engine"],
        "features": ["advanced_auction"],
    },
    {
        "code": "addon_api_integrations",
        "name": "API & External Integrations",
        "description": "External webhook/API access and transactional email provider connectors.",
        "monthly_price_inr": 2999,
        "annual_price_inr": 29990,
        "one_time_price_inr": 7999,
        "billing_type": "recurring",
        "dependencies_json": ["core_tournament"],
        "features": ["api_integrations"],
    },
]


def summarize_module_access(enabled_features: Set[str]) -> Dict[str, bool]:
    """Summarize independent operational pillar availability without hardcoding edition names."""
    return {
        "bidding": "auction_engine" in enabled_features,
        "broadcasting": "broadcast_studio" in enabled_features,
        "match_management": "live_scoring" in enabled_features,
        "obs_integration": "obs_integration" in enabled_features,
        "sponsorship": "sponsor_manager" in enabled_features,
    }


def validate_feature_dependencies(
    target_feature_keys: Set[str],
    feature_map: Dict[str, Feature],
) -> Tuple[bool, Dict[str, List[str]]]:
    """Check that every enabled feature has all its required dependencies satisfied."""
    missing: Dict[str, List[str]] = {}
    for key in sorted(target_feature_keys):
        feat = feature_map.get(key)
        if not feat:
            continue
        deps = feat.dependencies_json or []
        unmet = [d for d in deps if d not in target_feature_keys]
        if unmet:
            missing[key] = unmet
    return len(missing) == 0, missing


def ensure_commercial_catalogue(db: Session) -> Dict[str, Edition]:
    """Seed initial Features, Editions, and Add-ons idempotently without overwriting seller edits."""
    feature_map: Dict[str, Feature] = {f.key: f for f in db.query(Feature).all()}
    for item in INITIAL_FEATURES:
        if item["key"] not in feature_map:
            feat = Feature(**item)
            db.add(feat)
            db.flush()
            feature_map[feat.key] = feat

    edition_map: Dict[str, Edition] = {e.code: e for e in db.query(Edition).all()}
    for ed_data in INITIAL_EDITIONS:
        code = ed_data["code"]
        if code not in edition_map:
            feat_keys = ed_data["features"]
            fields = {k: v for k, v in ed_data.items() if k != "features"}
            ed = Edition(**fields)
            db.add(ed)
            db.flush()
            for fk in feat_keys:
                f = feature_map.get(fk)
                if f:
                    db.add(EditionFeature(edition_id=ed.id, feature_id=f.id))
            edition_map[code] = ed

    existing_addons = {a.code: a for a in db.query(Addon).all()}
    for ad_data in INITIAL_ADDONS:
        code = ad_data["code"]
        if code not in existing_addons:
            feat_keys = ad_data["features"]
            fields = {k: v for k, v in ad_data.items() if k != "features"}
            ad = Addon(**fields)
            db.add(ad)
            db.flush()
            for fk in feat_keys:
                f = feature_map.get(fk)
                if f:
                    db.add(AddonFeature(addon_id=ad.id, feature_id=f.id))

    db.commit()
    return edition_map
