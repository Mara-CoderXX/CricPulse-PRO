from app.tests.helpers import login_as


def test_websocket_multiple_clients_live_updates_and_reconnect_recovery(client):
    auctioneer_headers = login_as(client, "auctioneer")
    bidder_rs = login_as(client, "bidder_rs")

    # Ensure auction is live with an active player
    client.post("/api/auction/1/start", headers=auctioneer_headers)
    client.post("/api/auction/1/next-player", headers=auctioneer_headers)

    # Connect two simultaneous WebSocket clients (e.g., Projector + OBS Overlay)
    with client.websocket_connect("/ws/auction/1") as ws1, client.websocket_connect("/ws/auction/1") as ws2:
        sync1 = ws1.receive_json()
        sync2 = ws2.receive_json()
        assert sync1["event"] == "state.sync"
        assert sync2["event"] == "state.sync"
        assert sync1["data"]["current_player"] is not None

        # Place bid via REST
        bid_res = client.post("/api/auction/1/bid", headers=bidder_rs, json={})
        assert bid_res.status_code == 200
        bid_amt = bid_res.json()["current_bid"]

        # Both clients receive live broadcast
        msg1 = ws1.receive_json()
        msg2 = ws2.receive_json()
        assert msg1["event"] == "bid.placed"
        assert msg2["event"] == "bid.placed"
        assert msg1["data"]["current_bid"] == bid_amt
        assert msg2["data"]["current_bid"] == bid_amt

    # Reconnect a fresh client -> receives latest authoritative state immediately
    with client.websocket_connect("/ws/auction/1") as ws3:
        reconnected = ws3.receive_json()
        assert reconnected["event"] == "state.sync"
        assert reconnected["data"]["current_bid"] == bid_amt
        assert reconnected["data"]["current_bidder_team"]["short_name"] == "RS"
