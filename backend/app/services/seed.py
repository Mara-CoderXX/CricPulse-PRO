from datetime import date, datetime, timedelta, timezone
from sqlalchemy.orm import Session
from app.core.security import ROLE_DEFINITIONS, hash_password
from app.models.auth import Permission, Role, RolePermission, User
from app.models.commercial import OrganisationSubscription
from app.models.seller import GlobalConfig, SellerAdmin
from app.models.subscription import SubscriptionLicense, SubscriptionPlan
from app.models.tenant import Organisation, OrganisationMember, OrganisationSetting
from app.models.tournament import AuctionSetting, PlayerCategory, Tournament, TournamentAdmin
from app.models.team import Team, TeamBidder, TeamMember
from app.models.player import Player, PlayerRegistration
from app.models.auction import AuctionQueue, AuctionSession, PurseTransaction
from app.models.match import Match
from app.services.feature_registry import ensure_commercial_catalogue
from app.services.utils import generate_qr_code


def ensure_roles_and_permissions(db: Session) -> dict[str, Role]:
    all_perm_codes = set()
    for cfg in ROLE_DEFINITIONS.values():
        for p in cfg["permissions"]:
            if p != "*":
                all_perm_codes.add(p)

    perm_map: dict[str, Permission] = {}
    for code in sorted(all_perm_codes):
        perm = db.query(Permission).filter(Permission.code == code).first()
        if not perm:
            perm = Permission(code=code, description=f"Permission: {code}")
            db.add(perm)
            db.flush()
        perm_map[code] = perm

    role_map: dict[str, Role] = {}
    for role_name, cfg in ROLE_DEFINITIONS.items():
        role = db.query(Role).filter(Role.name == role_name).first()
        if not role:
            role = Role(
                name=role_name,
                display_name=cfg["display_name"],
                description=cfg["description"],
            )
            db.add(role)
            db.flush()
        else:
            role.display_name = cfg["display_name"]
            role.description = cfg["description"]
        role_map[role_name] = role

        existing_rp = {
            rp.permission_id
            for rp in db.query(RolePermission).filter(RolePermission.role_id == role.id).all()
        }
        target_codes = all_perm_codes if "*" in cfg["permissions"] else cfg["permissions"]
        for code in target_codes:
            p = perm_map[code]
            if p.id not in existing_rp:
                db.add(RolePermission(role_id=role.id, permission_id=p.id))

    db.commit()
    return role_map


def ensure_subscription_plans(db: Session) -> dict[str, SubscriptionPlan]:
    # Remove any legacy free-trial plan
    legacy_trial = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == "trial").first()
    if legacy_trial:
        used = db.query(SubscriptionLicense).filter(SubscriptionLicense.plan_id == legacy_trial.id).count()
        if used == 0:
            db.delete(legacy_trial)
            db.flush()

    plans_seed = [
        {
            "code": "league_standard",
            "name": "Single League Pass",
            "tagline": "Built for city & taluka-level tournaments handling multi-lakh franchise purses",
            "price_inr": 14999,
            "duration_days": 45,
            "max_tournaments": 2,
            "max_teams": 12,
            "max_players": 250,
            "features_json": [
                "Up to 2 Tournaments & 12 Franchises",
                "Real-time WebSocket Bidding & Purse Engine",
                "Full-Screen Stadium Projector Display",
                "Built-in Broadcast Studio + Local Recording",
                "Runs on Mac, Windows, Android & iOS (PWA)",
            ],
            "is_popular": False,
        },
        {
            "code": "district_pro",
            "name": "District & City Pro",
            "tagline": "Complete commercial auction + integrated YouTube/Instagram live broadcast suite",
            "price_inr": 34999,
            "duration_days": 180,
            "max_tournaments": 10,
            "max_teams": 24,
            "max_players": 600,
            "features_json": [
                "Up to 10 Tournaments & 24 Franchises",
                "Built-In Live Camera Studio (Replaces OBS)",
                "Direct YouTube, Instagram & RTMP Streaming",
                "IPL-Grade Motion Graphics & Screenplays",
                "Oracle Cloud + Free Domain Deploy Kit & Backups",
            ],
            "is_popular": True,
        },
        {
            "code": "mega_enterprise",
            "name": "Premier Franchise Enterprise",
            "tagline": "Year-round multi-league license for associations, academies & broadcast agencies",
            "price_inr": 79999,
            "duration_days": 365,
            "max_tournaments": 100,
            "max_teams": 64,
            "max_players": 3000,
            "features_json": [
                "Unlimited Auctions & Teams (365 Days)",
                "PostgreSQL + Docker Production Stack",
                "All 4 Broadcast Themes + Custom Branding",
                "Full Audit Logs & Immutable Purse Ledger",
                "Cross-Platform Bundle + Persistent Server Key",
            ],
            "is_popular": False,
        },
    ]

    plan_map: dict[str, SubscriptionPlan] = {}
    for item in plans_seed:
        plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.code == item["code"]).first()
        if not plan:
            plan = SubscriptionPlan(**item)
            db.add(plan)
            db.flush()
        else:
            for k, v in item.items():
                setattr(plan, k, v)
        plan_map[item["code"]] = plan
    db.commit()
    return plan_map


def seed_demo_data(db: Session) -> None:
    role_map = ensure_roles_and_permissions(db)
    plan_map = ensure_subscription_plans(db)
    edition_map = ensure_commercial_catalogue(db)

    seller_seeded = False
    if db.query(SellerAdmin).count() == 0:
        db.add(
            SellerAdmin(
                email="seller@cricpulse.local",
                username="seller",
                full_name="CricPulse Platform Owner",
                hashed_password=hash_password("Seller@2026"),
                mfa_enabled=False,
                is_active=True,
            )
        )
        seller_seeded = True
    if db.query(GlobalConfig).count() == 0:
        for k, v in (
            ("default_edition_code", {"value": "starter"}),
            ("default_interface_mode", {"value": "simple"}),
            ("maintenance_mode", {"enabled": False, "message": ""}),
            ("global_banner", {"enabled": False, "text": ""}),
            ("security_policy", {"min_password_length": 8, "require_seller_mfa_in_prod": True}),
            ("default_branding", {"app_name": "CricPulse Pro", "primary_color": "#00D4FF"}),
        ):
            db.add(GlobalConfig(key=k, value_json=v, is_sensitive=False))
        seller_seeded = True
    if seller_seeded:
        db.commit()

    # Ensure pre-existing local databases upgraded from earlier schemas have a default organisation,
    # memberships, subscription, and non-null organisation_id on existing tournaments.
    if db.query(Tournament).count() > 0:
        org = db.query(Organisation).order_by(Organisation.id.asc()).first()
        if not org:
            org = Organisation(
                name="Metro Premier League Committee",
                slug="metro-premier-league",
                org_type="tournament_operator",
                location="Pune, Maharashtra",
                contact_email="superadmin@cricpulse.local",
                contact_phone="+91-9810000001",
                status="active",
                default_interface_mode="professional",
                onboarding_completed=True,
            )
            db.add(org)
            db.flush()
            db.add(
                OrganisationSetting(
                    organisation_id=org.id,
                    interface_mode="professional",
                    branding_json={"primary_color": "#00D4FF", "accent_color": "#F59E0B"},
                    basic_settings_json={"language": "en-IN", "timezone": "Asia/Kolkata"},
                    advanced_settings_json={"export_format": "csv"},
                )
            )
        db.query(Tournament).filter(Tournament.organisation_id.is_(None)).update({"organisation_id": org.id})
        db.query(SubscriptionLicense).filter(SubscriptionLicense.organisation_id.is_(None)).update({"organisation_id": org.id})
        for u in db.query(User).all():
            has_mem = db.query(OrganisationMember).filter(OrganisationMember.user_id == u.id).first()
            if not has_mem:
                db.add(
                    OrganisationMember(
                        organisation_id=org.id,
                        user_id=u.id,
                        role_id=u.role_id,
                        is_default=True,
                        is_active=True,
                    )
                )
        if db.query(OrganisationSubscription).filter(OrganisationSubscription.organisation_id == org.id).count() == 0:
            now = datetime.now(timezone.utc)
            pro_ed = edition_map.get("professional") or next(iter(edition_map.values()))
            db.add(
                OrganisationSubscription(
                    organisation_id=org.id,
                    edition_id=pro_ed.id,
                    billing_cycle="annual",
                    status="active",
                    started_at=now,
                    expires_at=now + timedelta(days=180),
                    grandfathered_limits_json=dict(pro_ed.limits_json or {}),
                    notes="Backfilled Demo Professional Subscription",
                )
            )
        db.commit()
        return

    demo_pw = hash_password("Cricket@2026")

    org = db.query(Organisation).filter(Organisation.slug == "metro-premier-league").first()
    if not org:
        org = Organisation(
            name="Metro Premier League Committee",
            slug="metro-premier-league",
            org_type="tournament_operator",
            location="Pune, Maharashtra",
            contact_email="superadmin@cricpulse.local",
            contact_phone="+91-9810000001",
            status="active",
            default_interface_mode="professional",
            onboarding_completed=True,
        )
        db.add(org)
        db.flush()
        db.add(
            OrganisationSetting(
                organisation_id=org.id,
                interface_mode="professional",
                branding_json={"primary_color": "#00D4FF", "accent_color": "#F59E0B"},
                basic_settings_json={"language": "en-IN", "timezone": "Asia/Kolkata"},
                advanced_settings_json={"export_format": "csv"},
            )
        )

    def get_or_create_user(email: str, username: str, full_name: str, role_name: str, phone: str = "+91-9800000000") -> User:
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(
                email=email,
                username=username,
                full_name=full_name,
                phone=phone,
                hashed_password=demo_pw,
                role_id=role_map[role_name].id,
                is_active=True,
                is_verified=True,
            )
            db.add(u)
            db.flush()
        member = db.query(OrganisationMember).filter(
            OrganisationMember.organisation_id == org.id,
            OrganisationMember.user_id == u.id,
        ).first()
        if not member:
            db.add(
                OrganisationMember(
                    organisation_id=org.id,
                    user_id=u.id,
                    role_id=u.role_id,
                    is_default=True,
                    is_active=True,
                )
            )
        return u

    super_admin = get_or_create_user("superadmin@cricpulse.local", "superadmin", "Vikramaditya Rao", "super_admin", "+91-9810000001")
    operator = get_or_create_user("operator@cricpulse.local", "operator", "Rohan Kulkarni", "operator", "+91-9810000004")
    viewer = get_or_create_user("viewer@cricpulse.local", "viewer", "Public Viewer", "viewer", "+91-9810000007")

    # Seed active remembered subscription for Super Admin & Organisation
    now = datetime.now(timezone.utc)
    lic = db.query(SubscriptionLicense).filter(SubscriptionLicense.license_key == "CRIC-DIST-DEMO-2026").first()
    if not lic:
        lic = SubscriptionLicense(
            organisation_id=org.id,
            license_key="CRIC-DIST-DEMO-2026",
            plan_id=plan_map["district_pro"].id,
            buyer_name=super_admin.full_name,
            buyer_email=super_admin.email,
            organization_name="Metro Premier League Committee",
            payment_reference="PAY-SEED-2026",
            amount_paid_inr=34999,
            status="active",
            activated_by_user_id=super_admin.id,
            remember_token="demo-remember-superadmin-2026",
            device_label="Primary Auction Server",
            activated_at=now,
            expires_at=now + timedelta(days=180),
        )
        db.add(lic)
        db.flush()

    if db.query(OrganisationSubscription).filter(OrganisationSubscription.organisation_id == org.id).count() == 0:
        pro_ed = edition_map["professional"]
        db.add(
            OrganisationSubscription(
                organisation_id=org.id,
                edition_id=pro_ed.id,
                billing_cycle="annual",
                status="active",
                started_at=now,
                expires_at=now + timedelta(days=180),
                grandfathered_limits_json=dict(pro_ed.limits_json or {}),
                license_id=lic.id,
                notes="Seeded Professional Demo Subscription",
            )
        )

    tournament = Tournament(
        organisation_id=org.id,
        name="Metro Premier League 2026",
        short_name="MPL 2026",
        season="Season 4 · 2026",
        city="Pune District",
        venue="Deccan Gymkhana Cricket Stadium",
        start_date=date(2026, 12, 26),
        end_date=date(2027, 1, 12),
        status="auction_live",
        description="Official city and district-level franchise T20 cricket auction & championship.",
        created_by=super_admin.id,
    )
    db.add(tournament)
    db.flush()

    db.add(TournamentAdmin(tournament_id=tournament.id, user_id=operator.id))

    settings = AuctionSetting(
        tournament_id=tournament.id,
        initial_purse=10000000,
        min_squad_size=11,
        max_squad_size=18,
        base_bid_increment=50000,
        bid_increments_json=[
            {"up_to": 500000, "increment": 25000},
            {"up_to": 2000000, "increment": 50000},
            {"up_to": 5000000, "increment": 100000},
            {"up_to": None, "increment": 200000},
        ],
        countdown_seconds=30,
        reset_countdown_on_bid=True,
        allow_rtm=False,
        currency_symbol="₹",
    )
    db.add(settings)

    categories_data = [
        ("Marquee Icons", "MARQUEE", 500000, 1, 3, "#F59E0B", 1),
        ("Batsmen Pool", "BAT", 200000, 3, 7, "#00D4FF", 2),
        ("All-Rounders Pool", "AR", 250000, 2, 6, "#A855F7", 3),
        ("Fast & Spin Bowlers", "BOWL", 200000, 3, 7, "#10B981", 4),
        ("Wicketkeepers", "WK", 200000, 1, 3, "#EC4899", 5),
        ("District Emerging Stars", "LOCAL", 100000, 2, 6, "#38BDF8", 6),
    ]
    cat_map: dict[str, PlayerCategory] = {}
    for name, code, base_price, mn, mx, color, order in categories_data:
        cat = PlayerCategory(
            tournament_id=tournament.id,
            name=name,
            code=code,
            base_price=base_price,
            min_per_team=mn,
            max_per_team=mx,
            color=color,
            sort_order=order,
        )
        db.add(cat)
        db.flush()
        cat_map[code] = cat

    teams_seed = [
        ("Royal Strikers", "RS", "#F59E0B", "#7C3AED", "Arjun Singhania", "Pune Central", "approved"),
        ("Deccan Titans", "DT", "#00D4FF", "#1D4ED8", "Siddharth Joshi", "Shivajinagar", "approved"),
        ("Sahyadri Warriors", "SW", "#A855F7", "#4C1D95", "Nikhil Patwardhan", "Kothrud", "approved"),
        ("Western Challengers", "WC", "#10B981", "#065F46", "Riya Kapoor", "Baner", "approved"),
        ("Maratha Mavericks", "MM", "#EF4444", "#7F1D1D", "Pranav Gokhale", "Hadapsar", "approved"),
        ("Metro Knights", "MK", "#38BDF8", "#0F172A", "Devendra Bhosale", "Pimpri", "pending"),
    ]

    for idx, (name, short, c1, c2, owner_name, city, status) in enumerate(teams_seed, start=1):
        owner_email = f"owner.{short.lower()}@cricpulse.local"
        owner_user = get_or_create_user(owner_email, f"owner_{short.lower()}", owner_name, "team", f"+91-98200000{idx:02d}")
        bidder_email = f"bidder.{short.lower()}@cricpulse.local"
        bidder_user = get_or_create_user(bidder_email, f"bidder_{short.lower()}", f"{short} Lead Bidder", "team", f"+91-98300000{idx:02d}")

        team_code = f"MPL-T{idx:03d}"
        reg_code = f"REG-T-{tournament.id}-{idx:03d}"
        qr_path = generate_qr_code(f"TEAM|{team_code}|{name}|{tournament.short_name}", f"team_{team_code}")

        team = Team(
            tournament_id=tournament.id,
            team_code=team_code,
            registration_code=reg_code,
            name=name,
            short_name=short,
            primary_color=c1,
            secondary_color=c2,
            owner_user_id=owner_user.id,
            owner_name=owner_name,
            owner_phone=f"+91-98200000{idx:02d}",
            owner_email=owner_email,
            city=city,
            representative_name=f"{short} Team Manager",
            representative_phone=f"+91-98400000{idx:02d}",
            qr_code_path=qr_path,
            status=status,
            reviewed_by=operator.id if status == "approved" else None,
            reviewed_at=now if status == "approved" else None,
            initial_purse=10000000,
            spent_purse=0,
            remaining_purse=10000000,
            players_count=0,
        )
        db.add(team)
        db.flush()

        db.add(TeamMember(team_id=team.id, user_id=owner_user.id, name=owner_name, role_title="Franchise Owner", phone=team.owner_phone, email=owner_email))
        db.add(TeamBidder(team_id=team.id, user_id=bidder_user.id, bidder_name=bidder_user.full_name, phone=bidder_user.phone, email=bidder_email, is_active=(status == "approved"), nominated_by=owner_user.id))

        if status == "approved":
            db.add(
                PurseTransaction(
                    tournament_id=tournament.id,
                    team_id=team.id,
                    transaction_type="initial_allocation",
                    amount=10000000,
                    balance_before=0,
                    balance_after=10000000,
                    description=f"Initial tournament purse allocation for {team.name}",
                    created_by=operator.id,
                )
            )

    players_seed = [
        ("Aarav Sharma", "Batsman", "Right-hand bat", "Right-arm offbreak", "State", "MARQUEE", 500000, {"matches": 68, "runs": 2410, "wickets": 12, "batting_avg": 43.8, "strike_rate": 148.6, "economy": 7.4, "highest_score": "114*", "best_bowling": "2/18"}, "State T20 MVP 2025", "approved"),
        ("Rohan Verma", "All-rounder", "Left-hand bat", "Left-arm fast-medium", "State", "MARQUEE", 500000, {"matches": 54, "runs": 1480, "wickets": 64, "batting_avg": 34.4, "strike_rate": 152.1, "economy": 7.1, "highest_score": "89", "best_bowling": "4/19"}, "District Cup Captain", "approved"),
        ("Karanveer Gill", "Bowler", "Right-hand bat", "Right-arm fast", "State", "MARQUEE", 500000, {"matches": 61, "runs": 290, "wickets": 88, "batting_avg": 13.5, "strike_rate": 118.0, "economy": 6.8, "highest_score": "34", "best_bowling": "5/14"}, "Leading Wicket-Taker 2025", "approved"),
        ("Devansh Kulkarni", "Wicketkeeper", "Right-hand bat", "None", "District", "WK", 250000, {"matches": 47, "runs": 1590, "wickets": 0, "batting_avg": 38.7, "strike_rate": 141.2, "economy": 0.0, "highest_score": "96*", "best_bowling": "0/0"}, "Best Gloveman Award", "approved"),
        ("Yashraj Pawar", "Batsman", "Left-hand bat", "Right-arm legbreak", "District", "BAT", 200000, {"matches": 42, "runs": 1340, "wickets": 8, "batting_avg": 36.2, "strike_rate": 139.5, "economy": 7.8, "highest_score": "92", "best_bowling": "2/22"}, "Powerplay Specialist", "approved"),
        ("Ishaan Deshpande", "All-rounder", "Right-hand bat", "Right-arm legbreak", "District", "AR", 250000, {"matches": 50, "runs": 1120, "wickets": 51, "batting_avg": 29.5, "strike_rate": 136.4, "economy": 6.9, "highest_score": "74", "best_bowling": "4/21"}, "U-23 Zonal All-Rounder", "approved"),
        ("Siddhant Nair", "Bowler", "Right-hand bat", "Slow left-arm orthodox", "District", "BOWL", 200000, {"matches": 49, "runs": 180, "wickets": 67, "batting_avg": 11.2, "strike_rate": 105.0, "economy": 6.2, "highest_score": "26", "best_bowling": "4/12"}, "Economy King 2025", "approved"),
        ("Aditya Chavan", "Batsman", "Right-hand bat", "Right-arm medium", "Local", "LOCAL", 100000, {"matches": 28, "runs": 860, "wickets": 6, "batting_avg": 31.8, "strike_rate": 144.0, "economy": 8.1, "highest_score": "81*", "best_bowling": "1/15"}, "Club Championship Winner", "approved"),
        ("Prateek Bhosale", "Bowler", "Left-hand bat", "Left-arm fast", "District", "BOWL", 200000, {"matches": 38, "runs": 145, "wickets": 53, "batting_avg": 12.1, "strike_rate": 112.4, "economy": 7.3, "highest_score": "29*", "best_bowling": "4/18"}, "Death Over Specialist", "approved"),
        ("Harshvardhan Kale", "Wicketkeeper", "Left-hand bat", "None", "District", "WK", 200000, {"matches": 36, "runs": 1015, "wickets": 0, "batting_avg": 33.8, "strike_rate": 134.9, "economy": 0.0, "highest_score": "79", "best_bowling": "0/0"}, "42 Dismissals in Season", "approved"),
        ("Omkar Shinde", "All-rounder", "Right-hand bat", "Right-arm fast-medium", "Local", "LOCAL", 150000, {"matches": 31, "runs": 690, "wickets": 34, "batting_avg": 26.5, "strike_rate": 138.2, "economy": 7.5, "highest_score": "64", "best_bowling": "3/17"}, "Emerging Local Star", "approved"),
        ("Tanmay Joshi", "Batsman", "Right-hand bat", "Right-arm offbreak", "District", "BAT", 200000, {"matches": 40, "runs": 1210, "wickets": 11, "batting_avg": 35.6, "strike_rate": 132.8, "economy": 7.0, "highest_score": "88", "best_bowling": "2/14"}, "Inter-District Top Scorer", "approved"),
        ("Nitin Suryavanshi", "Bowler", "Right-hand bat", "Right-arm legbreak", "Local", "LOCAL", 100000, {"matches": 25, "runs": 95, "wickets": 39, "batting_avg": 9.5, "strike_rate": 98.0, "economy": 6.6, "highest_score": "21", "best_bowling": "4/16"}, "Wrist Spin Prospect", "approved"),
        ("Vivaan Malhotra", "All-rounder", "Left-hand bat", "Slow left-arm orthodox", "District", "AR", 250000, {"matches": 45, "runs": 980, "wickets": 48, "batting_avg": 28.0, "strike_rate": 140.5, "economy": 6.5, "highest_score": "71*", "best_bowling": "3/11"}, "Finisher Award", "pending"),
    ]

    approved_players = []
    for idx, (full_name, role, bat, bowl, cls, cat_code, base_price, stats, ach, status) in enumerate(players_seed, start=1):
        p_email = f"player{idx}@cricpulse.local"
        p_user = get_or_create_user(p_email, f"player{idx}", full_name, "player", f"+91-98500000{idx:02d}")
        player_code = f"MPL-P{idx:03d}"
        reg_code = f"REG-P-{tournament.id}-{idx:03d}"
        qr_path = generate_qr_code(f"PLAYER|{player_code}|{full_name}|{role}", f"player_{player_code}")

        player = Player(
            tournament_id=tournament.id,
            user_id=p_user.id,
            player_code=player_code,
            full_name=full_name,
            date_of_birth=date(1998 + (idx % 6), (idx % 12) + 1, (idx % 25) + 1),
            mobile=f"+91-98500000{idx:02d}",
            email=p_email,
            city="Pune",
            batting_style=bat,
            bowling_style=bowl,
            primary_role=role,
            classification=cls,
            playing_experience=f"{3 + (idx % 6)} Years Competitive Cricket",
            previous_teams="Pune District XI, Deccan Challengers",
            stats_json=stats,
            achievements=ach,
            preferred_category=cat_code,
            category_id=cat_map[cat_code].id,
            base_price=base_price,
            status="queued" if status == "approved" else "pending",
            qr_code_path=qr_path,
        )
        db.add(player)
        db.flush()

        db.add(
            PlayerRegistration(
                player_id=player.id,
                tournament_id=tournament.id,
                registration_code=reg_code,
                status=status,
                reviewed_by=operator.id if status == "approved" else None,
                reviewed_at=now if status == "approved" else None,
            )
        )
        if status == "approved":
            approved_players.append(player)

    session = AuctionSession(
        tournament_id=tournament.id,
        name="MPL 2026 Mega Auction",
        status="idle",
        countdown_remaining=30,
        countdown_total=30,
        active_overlay="live",
    )
    db.add(session)
    db.flush()

    for order_idx, p in enumerate(approved_players, start=1):
        db.add(
            AuctionQueue(
                session_id=session.id,
                player_id=p.id,
                queue_order=order_idx,
                lot_number=f"LOT-{order_idx:03d}",
                status="waiting",
            )
        )

    # Seed Opening Match fixture between first two approved teams
    approved_teams = db.query(Team).filter(Team.tournament_id == tournament.id, Team.status == "approved").order_by(Team.id.asc()).all()
    if len(approved_teams) >= 2:
        db.add(
            Match(
                tournament_id=tournament.id,
                match_number=1,
                match_title=f"Match 1: {approved_teams[0].short_name} vs {approved_teams[1].short_name}",
                team_a_id=approved_teams[0].id,
                team_b_id=approved_teams[1].id,
                venue=tournament.venue,
                overs_limit=20,
                status="scheduled",
            )
        )

    db.commit()
