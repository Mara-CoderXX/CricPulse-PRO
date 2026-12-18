from app.tests.helpers import login_as


def test_match_scheduling_live_ball_by_ball_scoring_commentary_undo_and_points_table(client):
    op_headers = login_as(client, "operator")

    # 1. Create a 2-over match between Team 1 (RS) and Team 2 (DT)
    created = client.post(
        "/api/matches",
        headers=op_headers,
        json={"tournament_id": 1, "team_a_id": 1, "team_b_id": 2, "overs_limit": 2},
    )
    assert created.status_code == 201, created.text
    match = created.json()
    match_id = match["id"]
    p_a = match["team_a"]["roster"]
    p_b = match["team_b"]["roster"]
    assert len(p_a) >= 3 and len(p_b) >= 2

    # 2. Toss & start 1st innings
    toss = client.post(
        f"/api/matches/{match_id}/toss-start",
        headers=op_headers,
        json={
            "toss_winner_id": 1,
            "toss_decision": "bat",
            "striker_player_id": p_a[0]["id"],
            "non_striker_player_id": p_a[1]["id"],
            "bowler_player_id": p_b[0]["id"],
        },
    )
    assert toss.status_code == 200
    assert toss.json()["status"] == "live"

    # 3. Connect authenticated WebSocket to match and record deliveries
    op_token = op_headers["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/ws/match/{match_id}?token={op_token}") as ws:
        sync = ws.receive_json()
        assert sync["event"] == "match.sync"

        # Delivery 1: SIX!
        b1 = client.post(
            f"/api/matches/{match_id}/ball",
            headers=op_headers,
            json={"runs_off_bat": 6},
        )
        assert b1.status_code == 200
        upd1 = ws.receive_json()
        assert upd1["event"] == "match.updated"
        assert upd1["data"]["innings"][0]["runs"] == 6
        assert "SIX!" in upd1["data"]["innings"][0]["recent_balls"][0]["commentary_text"]

        # Delivery 2: Wide (+1) -> does NOT increment legal balls
        b2 = client.post(
            f"/api/matches/{match_id}/ball",
            headers=op_headers,
            json={"extra_type": "wide", "extra_runs": 1},
        )
        assert b2.status_code == 200
        upd2 = ws.receive_json()
        assert upd2["data"]["innings"][0]["runs"] == 7
        assert upd2["data"]["innings"][0]["balls_bowled"] == 1

        # Delivery 3: Wicket!
        b3 = client.post(
            f"/api/matches/{match_id}/ball",
            headers=op_headers,
            json={"is_wicket": True, "wicket_type": "bowled", "new_batsman_id": p_a[2]["id"]},
        )
        assert b3.status_code == 200
        upd3 = ws.receive_json()
        assert upd3["data"]["innings"][0]["wickets"] == 1
        assert upd3["data"]["innings"][0]["balls_bowled"] == 2

        # Undo last ball (wicket undone)
        undo = client.post(f"/api/matches/{match_id}/undo-ball", headers=op_headers)
        assert undo.status_code == 200
        upd_undo = ws.receive_json()
        assert upd_undo["data"]["innings"][0]["wickets"] == 0
        assert upd_undo["data"]["innings"][0]["balls_bowled"] == 1

    # 4. End 1st innings (Team A finished at 7) and start 2nd innings (Team B chasing 8)
    end1 = client.post(f"/api/matches/{match_id}/end-innings", headers=op_headers)
    assert end1.status_code == 200
    assert end1.json()["status"] == "innings_break"

    start2 = client.post(
        f"/api/matches/{match_id}/start-second-innings",
        headers=op_headers,
        json={
            "striker_player_id": p_b[0]["id"],
            "non_striker_player_id": p_b[1]["id"],
            "bowler_player_id": p_a[0]["id"],
        },
    )
    assert start2.status_code == 200
    assert start2.json()["innings"][1]["target_runs"] == 8

    # Chase down 8 runs (FOUR + FOUR) -> auto-completes match!
    client.post(f"/api/matches/{match_id}/ball", headers=op_headers, json={"runs_off_bat": 4})
    win = client.post(f"/api/matches/{match_id}/ball", headers=op_headers, json={"runs_off_bat": 4})
    assert win.status_code == 200
    win_data = win.json()
    assert win_data["status"] == "completed"
    assert win_data["winner_team_id"] == 2
    assert "won by 10 wickets" in win_data["result_summary"]

    # 5. Verify Points Table & NRR updated
    pt = client.get("/api/matches/tournament/1/points-table")
    assert pt.status_code == 200
    rows = {r["team_id"]: r for r in pt.json()}
    assert rows[2]["won"] >= 1
    assert rows[2]["points"] >= 2
    assert rows[1]["lost"] >= 1
