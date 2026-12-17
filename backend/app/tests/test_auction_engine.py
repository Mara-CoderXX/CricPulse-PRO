import asyncio
from app.tests.helpers import login_as


def test_full_auction_bidding_purse_sold_unsold_and_undo_lifecycle(client):
    operator_headers = login_as(client, "operator")
    auctioneer_headers = login_as(client, "auctioneer")
    bidder_rs = login_as(client, "bidder_rs")
    bidder_dt = login_as(client, "bidder_dt")
    player_headers = login_as(client, "player1")

    # 1. Start auction -> auto selects first queued player (base price 500,000)
    start = client.post("/api/auction/1/start", headers=auctioneer_headers)
    assert start.status_code == 200, start.text
    state = start.json()
    assert state["status"] == "live"
    assert state["current_player"] is not None
    p1_id = state["current_player"]["id"]
    p1_base = state["current_player"]["base_price"]

    # 2. Unauthorised role (player) cannot bid
    unauth_bid = client.post("/api/auction/1/bid", headers=player_headers, json={})
    assert unauth_bid.status_code == 403

    # 3. Bidder RS cannot bid on behalf of another team (team_id=2)
    cross_bid = client.post("/api/auction/1/bid", headers=bidder_rs, json={"team_id": 2})
    assert cross_bid.status_code == 403

    # 4. Opening bid below base price is rejected
    low_bid = client.post("/api/auction/1/bid", headers=bidder_rs, json={"amount": p1_base - 10000})
    assert low_bid.status_code == 400

    # 5. Valid opening bid by RS
    b1 = client.post(
        "/api/auction/1/bid",
        headers=bidder_rs,
        json={"client_request_id": "req-b1"},
    )
    assert b1.status_code == 200
    assert b1.json()["current_bid"] == p1_base
    assert b1.json()["current_bidder_team"]["short_name"] == "RS"

    # Duplicate idempotent request returns state cleanly without double-bidding
    b1_dup = client.post(
        "/api/auction/1/bid",
        headers=bidder_rs,
        json={"client_request_id": "req-b1"},
    )
    assert b1_dup.status_code == 200
    assert b1_dup.json()["current_bid"] == p1_base

    # RS cannot outbid itself
    self_outbid = client.post("/api/auction/1/bid", headers=bidder_rs, json={})
    assert self_outbid.status_code == 400

    # 6. DT outbids RS using tiered increment
    next_expected = b1.json()["next_bid_amount"]
    b2 = client.post("/api/auction/1/bid", headers=bidder_dt, json={})
    assert b2.status_code == 200
    assert b2.json()["current_bid"] == next_expected
    assert b2.json()["current_bidder_team"]["short_name"] == "DT"

    # 7. Exceeding remaining purse is strictly rejected
    over_purse = client.post(
        "/api/auction/1/bid",
        headers=bidder_rs,
        json={"amount": 99999999},
    )
    assert over_purse.status_code == 400

    # 8. Undo latest bid (DT's bid undone -> reverts to RS's bid)
    undo1 = client.post("/api/auction/1/undo", headers=operator_headers)
    assert undo1.status_code == 200
    assert undo1.json()["current_bid"] == p1_base
    assert undo1.json()["current_bidder_team"]["short_name"] == "RS"

    # 9. DT bids again, then Auctioneer declares SOLD
    b3 = client.post("/api/auction/1/bid", headers=bidder_dt, json={})
    assert b3.status_code == 200
    final_price = b3.json()["current_bid"]

    sold = client.post("/api/auction/1/sold", headers=auctioneer_headers)
    assert sold.status_code == 200
    sold_state = sold.json()
    assert sold_state["last_result"]["status"] == "sold"
    assert sold_state["last_result"]["winning_team"]["short_name"] == "DT"

    # Verify DT purse & squad consistency in DB
    dt_team = client.get("/api/teams/2").json()
    assert dt_team["spent_purse"] == final_price
    assert dt_team["remaining_purse"] == dt_team["initial_purse"] - dt_team["spent_purse"]
    assert dt_team["players_count"] == 1
    assert dt_team["squad"][0]["player_id"] == p1_id

    # 10. Undo confirmed SOLD result -> refunds DT purse and puts player back on block!
    undo_sold = client.post("/api/auction/1/undo", headers=operator_headers)
    assert undo_sold.status_code == 200
    assert undo_sold.json()["current_player"]["id"] == p1_id
    dt_after_undo = client.get("/api/teams/2").json()
    assert dt_after_undo["spent_purse"] == 0.0
    assert dt_after_undo["remaining_purse"] == dt_after_undo["initial_purse"]
    assert dt_after_undo["players_count"] == 0

    # Re-confirm SOLD for p1 so next lot moves forward
    client.post("/api/auction/1/sold", headers=auctioneer_headers)

    # 11. Next player -> mark UNSOLD
    nxt = client.post("/api/auction/1/next-player", headers=operator_headers)
    assert nxt.status_code == 200
    assert nxt.json()["current_player"] is not None
    unsold = client.post("/api/auction/1/unsold", headers=auctioneer_headers)
    assert unsold.status_code == 200
    assert unsold.json()["last_result"]["status"] == "unsold"


def test_simultaneous_bids_and_reports_consistency(client):
    from concurrent.futures import ThreadPoolExecutor

    auctioneer_headers = login_as(client, "auctioneer")
    admin_headers = login_as(client, "tadmin")
    bidder_rs = login_as(client, "bidder_rs")
    bidder_dt = login_as(client, "bidder_dt")

    client.post("/api/auction/1/start", headers=auctioneer_headers)
    nxt = client.post("/api/auction/1/next-player", headers=auctioneer_headers)
    assert nxt.status_code == 200
    base_price = nxt.json()["current_player"]["base_price"]

    # Two teams attempt an opening bid at the exact same amount concurrently
    def submit_bid(headers):
        return client.post("/api/auction/1/bid", headers=headers, json={"amount": base_price})

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(submit_bid, bidder_rs)
        f2 = pool.submit(submit_bid, bidder_dt)
        r1, r2 = f1.result(), f2.result()

    # Exactly one succeeds at base_price, the other is cleanly rejected because min bid incremented
    codes = sorted([r1.status_code, r2.status_code])
    assert codes == [200, 400]

    # Verify reports endpoint reflects accurate spending and history
    rep = client.get("/api/reports/1/summary", headers=admin_headers)
    assert rep.status_code == 200
    data = rep.json()
    assert len(data["team_spending"]) >= 5
    assert len(data["purchase_history"]) >= 1
    assert len(data["purse_ledger"]) >= 5

