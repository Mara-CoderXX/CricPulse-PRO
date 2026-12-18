import app.core.database as db_mod
from app.core.security import hash_password
from app.models.seller import SellerAdmin
from app.tests.helpers import login_as


def _seller_headers(client) -> dict:
    db = db_mod.SessionLocal()
    try:
        if not db.query(SellerAdmin).filter(SellerAdmin.username == "seller_pkg").first():
            db.add(
                SellerAdmin(
                    email="seller_pkg@cricpulse.local",
                    username="seller_pkg",
                    full_name="Package Seller",
                    hashed_password=hash_password("SellerPkg@2026"),
                    is_active=True,
                    mfa_enabled=False,
                )
            )
            db.commit()
    finally:
        db.close()

    res = client.post("/api/seller/auth/login", json={"identifier": "seller_pkg", "password": "SellerPkg@2026"})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _create_org_and_tournament(client, s_headers: dict, slug_prefix: str, edition_code: str) -> tuple[dict, int]:
    cust = client.post(
        "/api/seller/customers",
        json={
            "name": f"{slug_prefix} Org",
            "org_type": "local_organiser",
            "contact_email": f"{slug_prefix}@org.local",
            "admin_full_name": f"{slug_prefix} Admin",
            "admin_username": f"{slug_prefix}_admin",
            "admin_password": "Password@2026",
            "edition_code": edition_code,
            "billing_cycle": "monthly",
            "duration_days": 30,
        },
        headers=s_headers,
    )
    assert cust.status_code == 201, cust.text

    c_headers = login_as(client, f"{slug_prefix}_admin", "Password@2026")
    t_res = client.post(
        "/api/tournaments",
        json={"name": f"{slug_prefix} Cup", "short_name": slug_prefix[:6].upper(), "season": "2026", "city": "Jaipur"},
        headers=c_headers,
    )
    assert t_res.status_code in (200, 201), t_res.text
    return c_headers, t_res.json()["id"]


def test_bidding_match_and_broadcast_independent_packages(client):
    client.cookies.clear()
    s_headers = _seller_headers(client)

    # 1. Bidding Only customer
    bid_headers, bid_tid = _create_org_and_tournament(client, s_headers, "bidonly", "bidding_only")
    assert client.get(f"/api/auction/{bid_tid}/state", headers=bid_headers).status_code == 200
    assert client.get(f"/api/matches?tournament_id={bid_tid}", headers=bid_headers).status_code in (402, 403)
    assert client.post("/api/matches", json={"tournament_id": bid_tid, "team_a_id": 1, "team_b_id": 2}, headers=bid_headers).status_code in (402, 403)
    cap_bid = client.get("/api/broadcast/capabilities", headers=bid_headers).json()
    assert cap_bid["broadcast_entitled"] is False
    assert cap_bid["entitled_contexts"] == ["auction"]

    # 2. Match Only customer
    match_headers, match_tid = _create_org_and_tournament(client, s_headers, "matchonly", "match_only")
    assert client.get(f"/api/matches?tournament_id={match_tid}", headers=match_headers).status_code == 200
    assert client.get(f"/api/auction/{match_tid}/state", headers=match_headers).status_code in (402, 403)
    assert client.post(f"/api/auction/{match_tid}/start", headers=match_headers).status_code in (402, 403)
    cap_match = client.get("/api/broadcast/capabilities", headers=match_headers).json()
    assert cap_match["broadcast_entitled"] is False
    assert cap_match["entitled_contexts"] == ["match"]

    # 3. Bidding + Broadcasting customer (no match management)
    bb_headers, bb_tid = _create_org_and_tournament(client, s_headers, "bidcast", "bidding_broadcast")
    assert client.get(f"/api/auction/{bb_tid}/state", headers=bb_headers).status_code == 200
    assert client.get(f"/api/matches?tournament_id={bb_tid}", headers=bb_headers).status_code in (402, 403)
    cap_bb = client.get("/api/broadcast/capabilities", headers=bb_headers).json()
    assert cap_bb["broadcast_entitled"] is True
    assert cap_bb["obs_entitled"] is True
    assert cap_bb["entitled_contexts"] == ["auction"]
    assert "indoor_studio" in {e["id"] for e in cap_bb["context_profiles"]["auction"]["environments"]}

    # 4. Match + Broadcasting customer (no auction engine)
    mb_headers, mb_tid = _create_org_and_tournament(client, s_headers, "matchcast", "match_broadcast")
    assert client.get(f"/api/matches?tournament_id={mb_tid}", headers=mb_headers).status_code == 200
    assert client.get(f"/api/auction/{mb_tid}/state", headers=mb_headers).status_code in (402, 403)
    cap_mb = client.get("/api/broadcast/capabilities", headers=mb_headers).json()
    assert cap_mb["broadcast_entitled"] is True
    assert cap_mb["obs_entitled"] is True
    assert cap_mb["entitled_contexts"] == ["match"]
    assert "outdoor_daylight" in {e["id"] for e in cap_mb["context_profiles"]["match"]["environments"]}

    # 5. Buyers public catalogue reflects seller-configured packages & inquiry never alters org records
    client.cookies.clear()
    cat = client.get("/api/public/catalogue")
    assert cat.status_code == 200
    codes = {e["code"] for e in cat.json()["editions"]}
    assert {"bidding_only", "bidding_broadcast", "match_only", "match_broadcast"}.issubset(codes)

    inq = client.post(
        "/api/public/sales-inquiry",
        json={"full_name": "Sunil Joshi", "email": "sunil@district.in", "organisation_name": "Satara District", "interested_package": "bidding_broadcast"},
    )
    assert inq.status_code == 201
    ref_id = inq.json()["reference_id"]
    assert ref_id.startswith("INQ-")

    # 5b. Seller portal sees the inquiry in Buyer Inquiries Inbox & can update status
    inqs = client.get("/api/seller/inquiries", headers=s_headers)
    assert inqs.status_code == 200
    assert inqs.json()["new_count"] >= 1
    found_inq = next(i for i in inqs.json()["items"] if i["reference_id"] == ref_id)
    assert found_inq["email"] == "sunil@district.in"
    assert found_inq["status"] == "new"
    upd_inq = client.patch(f"/api/seller/inquiries/{found_inq['id']}", json={"status": "contacted"}, headers=s_headers)
    assert upd_inq.status_code == 200
    assert upd_inq.json()["status"] == "contacted"

    # 6. Seller can edit Edition price tags and disable trial badge cleanly
    eds = client.get("/api/seller/editions", headers=s_headers).json()
    target_ed = next(e for e in eds if e["code"] == "bidding_only")
    patch_res = client.patch(
        f"/api/seller/editions/{target_ed['id']}",
        json={
            "code": target_ed["code"],
            "name": target_ed["name"],
            "description": target_ed["description"],
            "customer_description": "Custom District Auction Tier",
            "monthly_price_inr": 2499,
            "annual_price_inr": 24990,
            "price_tag_label": "₹2,499 / tournament",
            "trial_days": 0,
            "trial_enabled": False,
            "trial_claim_note": "No public trial",
            "is_active_for_purchase": True,
            "support_level": target_ed["support_level"],
            "storage_limit_mb": target_ed["storage_limit_mb"],
            "limits_json": target_ed["limits_json"],
            "feature_keys": target_ed["feature_keys"],
            "sort_order": target_ed["sort_order"],
        },
        headers=s_headers,
    )
    assert patch_res.status_code == 200
    pub_ed = next(e for e in client.get("/api/public/catalogue").json()["editions"] if e["code"] == "bidding_only")
    assert pub_ed["price_tag_label"] == "₹2,499 / tournament"
    assert pub_ed["trial_enabled"] is False
    assert pub_ed["trial_days"] == 0

    # 7. Match squads endpoint never leaks auction prices or purses
    sq_res = client.get(f"/api/matches/tournament/{mb_tid}/squads", headers=mb_headers)
    assert sq_res.status_code == 200
    for tm in sq_res.json():
        assert "remaining_purse" not in tm
        assert "sold_price" not in tm
