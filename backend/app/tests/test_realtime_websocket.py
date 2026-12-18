from app.tests.helpers import login_as


def test_websocket_multiple_clients_live_updates_and_reconnect_recovery(client):
    auctioneer_headers = login_as(client, "operator")
    bidder_rs = login_as(client, "bidder_rs")
    op_token = auctioneer_headers["Authorization"].split(" ", 1)[1]

    # Ensure auction is live with an active player
    client.post("/api/auction/1/start", headers=auctioneer_headers)
    client.post("/api/auction/1/next-player", headers=auctioneer_headers)

    # Connect two simultaneous WebSocket clients (Operational + Public Projector/OBS)
    with client.websocket_connect(f"/ws/auction/1?token={op_token}") as ws1, client.websocket_connect("/ws/public/auction/1") as ws2:
        sync1 = ws1.receive_json()
        sync2 = ws2.receive_json()
        assert sync1["event"] == "state.sync"
        assert sync2["event"] == "state.sync"
        assert sync1["data"]["current_player"] is not None
        assert sync2["data"]["queue"] == []  # sanitized public payload

        # Place bid via REST
        bid_res = client.post("/api/auction/1/bid", headers=bidder_rs, json={})
        assert bid_res.status_code == 200
        bid_amt = bid_res.json()["current_bid"]
        seq_val = bid_res.json()["seq"]
        assert seq_val >= 1

        # Both clients receive live broadcast
        msg1 = ws1.receive_json()
        msg2 = ws2.receive_json()
        assert msg1["event"] == "bid.placed"
        assert msg2["event"] == "bid.placed"
        assert msg1["data"]["current_bid"] == bid_amt
        assert msg2["data"]["current_bid"] == bid_amt

    # Reconnect a fresh client -> receives latest authoritative state immediately
    with client.websocket_connect(f"/ws/auction/1?token={op_token}") as ws3:
        reconnected = ws3.receive_json()
        assert reconnected["event"] == "state.sync"
        assert reconnected["data"]["current_bid"] == bid_amt
        assert reconnected["data"]["current_bidder_team"]["short_name"] == "RS"
