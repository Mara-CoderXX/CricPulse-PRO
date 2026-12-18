from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import authenticate_websocket, get_current_user_optional, require_roles
from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.models.auction import TeamSquad
from app.models.auth import User
from app.models.match import BallEvent, Match, MatchInnings
from app.models.player import Player
from app.models.team import Team
from app.models.tenant import Organisation
from app.models.tournament import Tournament
from app.schemas.schemas import (
    BallEventRequest,
    ChangeBowlerRequest,
    MatchCreateRequest,
    StartSecondInningsRequest,
    TossStartRequest,
)
from app.services.entitlements import (
    assert_tournament_in_org,
    check_usage_limit,
    evaluate_organisation_entitlements,
    get_current_organisation,
    require_feature,
    resolve_user_organisation,
)
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/api/matches", tags=["Match Management & Commentary"])
ws_router = APIRouter(tags=["Match WebSocket"])
settings = get_settings()


async def broadcast_match_state(match_id: int, state: dict) -> None:
    await ws_manager.broadcast_room(f"match:{match_id}", "match.updated", state)
    await ws_manager.broadcast_room(f"public_match:{match_id}", "match.updated", state)


def _format_overs(balls: int) -> str:
    return f"{balls // 6}.{balls % 6}"


def _team_roster(db: Session, tournament_id: int, team_id: int) -> list[dict]:
    squad_rows = db.query(TeamSquad).filter(TeamSquad.team_id == team_id).all()
    if squad_rows:
        p_ids = [s.player_id for s in squad_rows]
        players = db.query(Player).filter(Player.id.in_(p_ids)).all()
    else:
        # Fallback for pre-auction exhibition fixtures: approved/queued tournament players
        players = (
            db.query(Player)
            .filter(Player.tournament_id == tournament_id, Player.status.in_(["approved", "queued", "sold"]))
            .order_by(Player.id.asc())
            .limit(15)
            .all()
        )
    return [
        {
            "id": p.id,
            "player_code": p.player_code,
            "full_name": p.full_name,
            "primary_role": p.primary_role,
            "photo_url": p.photo_url,
        }
        for p in players
    ]


def build_match_state(db: Session, match_id: int) -> dict:
    m = db.query(Match).filter(Match.id == match_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Match not found")

    ta = db.query(Team).filter(Team.id == m.team_a_id).first()
    tb = db.query(Team).filter(Team.id == m.team_b_id).first()
    innings_rows = (
        db.query(MatchInnings)
        .filter(MatchInnings.match_id == m.id)
        .order_by(MatchInnings.innings_number.asc())
        .all()
    )

    innings_out = []
    active_innings = None
    for inn in innings_rows:
        if not inn.is_completed:
            active_innings = inn
        bat_team = ta if ta and ta.id == inn.batting_team_id else tb
        bowl_team = tb if tb and tb.id == inn.bowling_team_id else ta

        balls = (
            db.query(BallEvent)
            .filter(BallEvent.innings_id == inn.id, BallEvent.is_undone == False)
            .order_by(BallEvent.id.asc())
            .all()
        )

        # Compute live batsman & bowler stats from ball events
        bat_stats: dict[int, dict] = {}
        bowl_stats: dict[int, dict] = {}
        for b in balls:
            if b.batsman_id:
                bs = bat_stats.setdefault(b.batsman_id, {"runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": False})
                bs["runs"] += b.runs_off_bat
                if b.extra_type != "wide":
                    bs["balls"] += 1
                if b.runs_off_bat == 4:
                    bs["fours"] += 1
                if b.runs_off_bat == 6:
                    bs["sixes"] += 1
            if b.is_wicket and b.dismissed_player_id:
                ds = bat_stats.setdefault(b.dismissed_player_id, {"runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": True})
                ds["out"] = True

            if b.bowler_id:
                bw = bowl_stats.setdefault(b.bowler_id, {"balls": 0, "runs": 0, "wickets": 0})
                if b.extra_type not in {"wide", "noball"}:
                    bw["balls"] += 1
                if b.extra_type not in {"bye", "legbye"}:
                    bw["runs"] += b.runs_off_bat + b.extra_runs
                if b.is_wicket and b.wicket_type != "run_out":
                    bw["wickets"] += 1

        def player_card(pid: Optional[int]) -> Optional[dict]:
            if not pid:
                return None
            p = db.query(Player).filter(Player.id == pid).first()
            if not p:
                return None
            bs = bat_stats.get(pid, {"runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": False})
            bw = bowl_stats.get(pid, {"balls": 0, "runs": 0, "wickets": 0})
            return {
                "id": p.id,
                "full_name": p.full_name,
                "primary_role": p.primary_role,
                "batting": bs,
                "bowling": {
                    "overs": _format_overs(bw["balls"]),
                    "runs": bw["runs"],
                    "wickets": bw["wickets"],
                },
            }

        crr = round((inn.runs / (inn.balls_bowled / 6)), 2) if inn.balls_bowled > 0 else 0.0
        rrr = None
        if inn.target_runs and not inn.is_completed:
            rem_balls = max(1, m.overs_limit * 6 - inn.balls_bowled)
            rem_runs = max(0, inn.target_runs - inn.runs)
            rrr = round(rem_runs / (rem_balls / 6), 2)

        latest_ball = balls[-1] if balls else None
        is_over_break = bool(inn.balls_bowled > 0 and inn.balls_bowled % 6 == 0 and not inn.is_completed)
        current_over_num = inn.balls_bowled // 6 if not is_over_break else max(0, (inn.balls_bowled // 6) - 1)
        this_over_balls = [
            {
                "id": b.id,
                "over_label": f"{b.over_number}.{b.ball_number}",
                "runs_off_bat": b.runs_off_bat,
                "extra_type": b.extra_type,
                "extra_runs": b.extra_runs,
                "is_wicket": b.is_wicket,
                "wicket_type": b.wicket_type,
            }
            for b in balls
            if b.over_number == current_over_num
        ]

        innings_out.append({
            "id": inn.id,
            "innings_number": inn.innings_number,
            "batting_team": {"id": bat_team.id, "name": bat_team.name, "short_name": bat_team.short_name, "primary_color": bat_team.primary_color} if bat_team else None,
            "bowling_team": {"id": bowl_team.id, "name": bowl_team.name, "short_name": bowl_team.short_name, "primary_color": bowl_team.primary_color} if bowl_team else None,
            "runs": inn.runs,
            "wickets": inn.wickets,
            "balls_bowled": inn.balls_bowled,
            "overs": _format_overs(inn.balls_bowled),
            "extras": inn.extras,
            "target_runs": inn.target_runs,
            "crr": crr,
            "rrr": rrr,
            "is_completed": inn.is_completed,
            "is_over_break": is_over_break,
            "this_over_balls": this_over_balls,
            "last_ball": {
                "id": latest_ball.id,
                "over_label": f"{latest_ball.over_number}.{latest_ball.ball_number}",
                "runs_off_bat": latest_ball.runs_off_bat,
                "extra_type": latest_ball.extra_type,
                "extra_runs": latest_ball.extra_runs,
                "is_wicket": latest_ball.is_wicket,
                "wicket_type": latest_ball.wicket_type,
                "commentary_text": latest_ball.commentary_text,
            } if latest_ball else None,
            "striker": player_card(inn.striker_player_id),
            "non_striker": player_card(inn.non_striker_player_id),
            "bowler": player_card(inn.bowler_player_id),
            "recent_balls": [
                {
                    "id": b.id,
                    "over_label": f"{b.over_number}.{b.ball_number}",
                    "runs_off_bat": b.runs_off_bat,
                    "extra_type": b.extra_type,
                    "extra_runs": b.extra_runs,
                    "is_wicket": b.is_wicket,
                    "wicket_type": b.wicket_type,
                    "commentary_text": b.commentary_text,
                }
                for b in reversed(balls[-24:])
            ],
        })

    return {
        "id": m.id,
        "tournament_id": m.tournament_id,
        "match_number": m.match_number,
        "match_title": m.match_title,
        "venue": m.venue,
        "overs_limit": m.overs_limit,
        "status": m.status,
        "active_overlay": getattr(m, "active_overlay", "score_bug") or "score_bug",
        "overlay_payload": getattr(m, "overlay_payload_json", {}) or {},
        "toss_winner_id": m.toss_winner_id,
        "toss_decision": m.toss_decision,
        "winner_team_id": m.winner_team_id,
        "result_summary": m.result_summary,
        "team_a": {
            "id": ta.id,
            "name": ta.name,
            "short_name": ta.short_name,
            "primary_color": ta.primary_color,
            "roster": _team_roster(db, m.tournament_id, ta.id),
        } if ta else None,
        "team_b": {
            "id": tb.id,
            "name": tb.name,
            "short_name": tb.short_name,
            "primary_color": tb.primary_color,
            "roster": _team_roster(db, m.tournament_id, tb.id),
        } if tb else None,
        "innings": innings_out,
        "active_innings_number": active_innings.innings_number if active_innings else None,
    }


def _generate_commentary(
    over_label: str,
    bowler_name: str,
    batsman_name: str,
    runs_off_bat: int,
    extra_type: str,
    is_wicket: bool,
    wicket_type: Optional[str],
    custom: Optional[str],
) -> str:
    if custom and custom.strip():
        return f"{over_label} {bowler_name} to {batsman_name}: {custom.strip()}"
    if is_wicket:
        w = (wicket_type or "out").replace("_", " ").upper()
        return f"{over_label} {bowler_name} to {batsman_name} — WICKET! ({w}) Big breakthrough for the fielding side!"
    if extra_type == "wide":
        return f"{over_label} {bowler_name} to {batsman_name} — WIDE ball down the leg/off channel."
    if extra_type == "noball":
        return f"{over_label} {bowler_name} to {batsman_name} — NO BALL! Overstepped; free hit coming up!"
    if runs_off_bat == 6:
        return f"{over_label} {bowler_name} to {batsman_name} — SIX! Launched cleanly into the stands!"
    if runs_off_bat == 4:
        return f"{over_label} {bowler_name} to {batsman_name} — FOUR! Cracked through the gap to the fence!"
    if runs_off_bat == 0:
        return f"{over_label} {bowler_name} to {batsman_name} — dot ball, tight line and length."
    return f"{over_label} {bowler_name} to {batsman_name} — {runs_off_bat} run{'s' if runs_off_bat > 1 else ''}, smart rotation of strike."


@router.get("")
def list_matches(
    tournament_id: Optional[int] = None,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    q = db.query(Match).join(Tournament, Tournament.id == Match.tournament_id)
    if current_user:
        org = resolve_user_organisation(db, current_user)
        ent = evaluate_organisation_entitlements(db, org.id)
        if "live_scoring" not in ent.get("enabled_features", []):
            raise HTTPException(
                status_code=403,
                detail="Match Management module is not enabled in your organisation's commercial package.",
            )
        q = q.filter(Tournament.organisation_id == org.id)
        if tournament_id:
            assert_tournament_in_org(db, tournament_id, org.id)
            q = q.filter(Match.tournament_id == tournament_id)
    else:
        q = q.filter(Tournament.is_public == True)
        if tournament_id:
            q = q.filter(Match.tournament_id == tournament_id)
    matches = q.order_by(Match.id.desc()).all()
    return [build_match_state(db, m.id) for m in matches]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_match(
    payload: MatchCreateRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "scorer", "tournament_admin")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("live_scoring")),
    db: Session = Depends(get_db),
):
    if payload.team_a_id == payload.team_b_id:
        raise HTTPException(status_code=400, detail="A team cannot play against itself")
    t = assert_tournament_in_org(db, payload.tournament_id, org.id)
    ta = db.query(Team).filter(Team.id == payload.team_a_id, Team.tournament_id == payload.tournament_id).first()
    tb = db.query(Team).filter(Team.id == payload.team_b_id, Team.tournament_id == payload.tournament_id).first()
    if not ta or not tb:
        raise HTTPException(status_code=404, detail="Tournament or teams not found")

    num = db.query(Match).filter(Match.tournament_id == payload.tournament_id).count() + 1
    m = Match(
        tournament_id=payload.tournament_id,
        match_number=num,
        match_title=payload.match_title or f"Match {num}: {ta.short_name} vs {tb.short_name}",
        team_a_id=ta.id,
        team_b_id=tb.id,
        venue=payload.venue or t.venue or t.city,
        overs_limit=payload.overs_limit,
        status="scheduled",
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return build_match_state(db, m.id)


@router.get("/{match_id}")
def get_match(match_id: int, db: Session = Depends(get_db)):
    return build_match_state(db, match_id)


@router.post("/{match_id}/toss-start")
async def toss_and_start_match(
    match_id: int,
    payload: TossStartRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "scorer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("live_scoring")),
    db: Session = Depends(get_db),
):
    m = db.query(Match).filter(Match.id == match_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Match not found")
    assert_tournament_in_org(db, m.tournament_id, org.id)
    check_usage_limit(db, org.id, "concurrent_matches", proposed_increment=1)
    if payload.toss_winner_id not in {m.team_a_id, m.team_b_id}:
        raise HTTPException(status_code=400, detail="Invalid toss winner")

    other_team = m.team_b_id if payload.toss_winner_id == m.team_a_id else m.team_a_id
    batting_team = payload.toss_winner_id if payload.toss_decision == "bat" else other_team
    bowling_team = other_team if batting_team == payload.toss_winner_id else payload.toss_winner_id

    m.toss_winner_id = payload.toss_winner_id
    m.toss_decision = payload.toss_decision
    m.status = "live"

    inn = db.query(MatchInnings).filter(MatchInnings.match_id == m.id, MatchInnings.innings_number == 1).first()
    if not inn:
        inn = MatchInnings(
            match_id=m.id,
            innings_number=1,
            batting_team_id=batting_team,
            bowling_team_id=bowling_team,
            striker_player_id=payload.striker_player_id,
            non_striker_player_id=payload.non_striker_player_id,
            bowler_player_id=payload.bowler_player_id,
        )
        db.add(inn)

    db.commit()
    state = build_match_state(db, m.id)
    await broadcast_match_state(m.id, state)
    return state


@router.post("/{match_id}/ball")
async def record_ball_event(
    match_id: int,
    payload: BallEventRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "scorer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("live_scoring")),
    db: Session = Depends(get_db),
):
    m = db.query(Match).filter(Match.id == match_id).first()
    if not m or m.status != "live":
        raise HTTPException(status_code=400, detail="Match is not currently live")
    assert_tournament_in_org(db, m.tournament_id, org.id)

    inn = (
        db.query(MatchInnings)
        .filter(MatchInnings.match_id == m.id, MatchInnings.is_completed == False)
        .order_by(MatchInnings.innings_number.desc())
        .first()
    )
    if not inn:
        raise HTTPException(status_code=400, detail="No active innings")

    legal = payload.extra_type not in {"wide", "noball"}
    over_num = inn.balls_bowled // 6
    ball_num = (inn.balls_bowled % 6) + 1 if legal else (inn.balls_bowled % 6)

    batsman = db.query(Player).filter(Player.id == inn.striker_player_id).first()
    bowler = db.query(Player).filter(Player.id == inn.bowler_player_id).first()
    over_label = f"{over_num}.{ball_num if legal else max(1, ball_num)}"

    commentary = _generate_commentary(
        over_label,
        bowler.full_name if bowler else "Bowler",
        batsman.full_name if batsman else "Batter",
        payload.runs_off_bat,
        payload.extra_type,
        payload.is_wicket,
        payload.wicket_type,
        payload.commentary_text,
    )

    total_extra = payload.extra_runs
    if payload.extra_type in {"wide", "noball"} and total_extra == 0:
        total_extra = 1

    dismissed_id = payload.dismissed_player_id or (inn.striker_player_id if payload.is_wicket else None)

    ev = BallEvent(
        match_id=m.id,
        innings_id=inn.id,
        over_number=over_num,
        ball_number=ball_num,
        batsman_id=inn.striker_player_id,
        non_striker_id=inn.non_striker_player_id,
        bowler_id=inn.bowler_player_id,
        runs_off_bat=payload.runs_off_bat,
        extra_type=payload.extra_type,
        extra_runs=total_extra,
        is_wicket=payload.is_wicket,
        wicket_type=payload.wicket_type,
        dismissed_player_id=dismissed_id,
        commentary_text=commentary,
    )
    db.add(ev)

    inn.runs += payload.runs_off_bat + total_extra
    inn.extras += total_extra
    if legal:
        inn.balls_bowled += 1
    if payload.is_wicket:
        inn.wickets += 1
        if payload.new_batsman_id:
            if dismissed_id == inn.non_striker_player_id:
                inn.non_striker_player_id = payload.new_batsman_id
            else:
                inn.striker_player_id = payload.new_batsman_id

    # Strike rotation on odd runs (when not wicket) + end of over
    if (payload.runs_off_bat % 2 == 1) or (payload.extra_type in {"bye", "legbye"} and total_extra % 2 == 1):
        inn.striker_player_id, inn.non_striker_player_id = inn.non_striker_player_id, inn.striker_player_id
    if legal and inn.balls_bowled % 6 == 0:
        inn.striker_player_id, inn.non_striker_player_id = inn.non_striker_player_id, inn.striker_player_id

    # Check innings / match completion
    max_balls = m.overs_limit * 6
    if inn.innings_number == 1 and (inn.wickets >= 10 or inn.balls_bowled >= max_balls):
        inn.is_completed = True
        m.status = "innings_break"
    elif inn.innings_number == 2:
        bat_team = db.query(Team).filter(Team.id == inn.batting_team_id).first()
        bowl_team = db.query(Team).filter(Team.id == inn.bowling_team_id).first()
        if inn.target_runs and inn.runs >= inn.target_runs:
            inn.is_completed = True
            m.status = "completed"
            m.winner_team_id = inn.batting_team_id
            m.result_summary = f"{bat_team.name if bat_team else 'Batting team'} won by {10 - inn.wickets} wickets"
        elif inn.wickets >= 10 or inn.balls_bowled >= max_balls:
            inn.is_completed = True
            m.status = "completed"
            if inn.target_runs and inn.runs == inn.target_runs - 1:
                m.result_summary = "Match Tied!"
            else:
                m.winner_team_id = inn.bowling_team_id
                margin = (inn.target_runs - 1 - inn.runs) if inn.target_runs else 0
                m.result_summary = f"{bowl_team.name if bowl_team else 'Bowling team'} won by {margin} runs"

    db.commit()
    state = build_match_state(db, m.id)
    await broadcast_match_state(m.id, state)
    return state


@router.post("/{match_id}/swap-strike")
async def swap_strike(
    match_id: int,
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    inn = db.query(MatchInnings).filter(MatchInnings.match_id == match_id, MatchInnings.is_completed == False).first()
    if not inn:
        raise HTTPException(status_code=400, detail="No active innings")
    inn.striker_player_id, inn.non_striker_player_id = inn.non_striker_player_id, inn.striker_player_id
    db.commit()
    state = build_match_state(db, match_id)
    await broadcast_match_state(match_id, state)
    return state


@router.post("/{match_id}/change-bowler")
async def change_bowler(
    match_id: int,
    payload: ChangeBowlerRequest,
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    inn = db.query(MatchInnings).filter(MatchInnings.match_id == match_id, MatchInnings.is_completed == False).first()
    if not inn:
        raise HTTPException(status_code=400, detail="No active innings")
    inn.bowler_player_id = payload.bowler_player_id
    db.commit()
    state = build_match_state(db, match_id)
    await broadcast_match_state(match_id, state)
    return state


@router.post("/{match_id}/end-innings")
async def end_current_innings(
    match_id: int,
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    m = db.query(Match).filter(Match.id == match_id).first()
    inn = db.query(MatchInnings).filter(MatchInnings.match_id == match_id, MatchInnings.is_completed == False).first()
    if not m or not inn:
        raise HTTPException(status_code=400, detail="No active innings")
    inn.is_completed = True
    if inn.innings_number == 1:
        m.status = "innings_break"
    else:
        m.status = "completed"
        bat_team = db.query(Team).filter(Team.id == inn.batting_team_id).first()
        bowl_team = db.query(Team).filter(Team.id == inn.bowling_team_id).first()
        if inn.target_runs and inn.runs >= inn.target_runs:
            m.winner_team_id = inn.batting_team_id
            m.result_summary = f"{bat_team.name if bat_team else ''} won by {10 - inn.wickets} wickets"
        elif inn.target_runs and inn.runs == inn.target_runs - 1:
            m.result_summary = "Match Tied!"
        else:
            m.winner_team_id = inn.bowling_team_id
            margin = max(0, (inn.target_runs - 1 - inn.runs)) if inn.target_runs else 0
            m.result_summary = f"{bowl_team.name if bowl_team else ''} won by {margin} runs"
    db.commit()
    state = build_match_state(db, match_id)
    await broadcast_match_state(match_id, state)
    return state


@router.post("/{match_id}/start-second-innings")
async def start_second_innings(
    match_id: int,
    payload: StartSecondInningsRequest,
    current_user: User = Depends(require_roles("super_admin", "operator")),
    db: Session = Depends(get_db),
):
    m = db.query(Match).filter(Match.id == match_id).first()
    inn1 = db.query(MatchInnings).filter(MatchInnings.match_id == match_id, MatchInnings.innings_number == 1).first()
    if not m or not inn1:
        raise HTTPException(status_code=400, detail="First innings not found")
    inn1.is_completed = True
    inn2 = MatchInnings(
        match_id=m.id,
        innings_number=2,
        batting_team_id=inn1.bowling_team_id,
        bowling_team_id=inn1.batting_team_id,
        target_runs=inn1.runs + 1,
        striker_player_id=payload.striker_player_id,
        non_striker_player_id=payload.non_striker_player_id,
        bowler_player_id=payload.bowler_player_id,
    )
    db.add(inn2)
    m.status = "live"
    db.commit()
    state = build_match_state(db, match_id)
    await broadcast_match_state(match_id, state)
    return state


@router.post("/{match_id}/undo-ball")
async def undo_last_ball(
    match_id: int,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "operator", "scorer")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("live_scoring")),
    db: Session = Depends(get_db),
):
    m = db.query(Match).filter(Match.id == match_id).first()
    if not m:
        raise HTTPException(status_code=400, detail="Match not found")
    assert_tournament_in_org(db, m.tournament_id, org.id)
    last_ball = (
        db.query(BallEvent)
        .filter(BallEvent.match_id == match_id, BallEvent.is_undone == False)
        .order_by(BallEvent.id.desc())
        .first()
    )
    if not m or not last_ball:
        raise HTTPException(status_code=400, detail="No ball event to undo")

    inn = db.query(MatchInnings).filter(MatchInnings.id == last_ball.innings_id).first()
    last_ball.is_undone = True
    if inn:
        inn.runs = max(0, inn.runs - (last_ball.runs_off_bat + last_ball.extra_runs))
        inn.extras = max(0, inn.extras - last_ball.extra_runs)
        if last_ball.extra_type not in {"wide", "noball"}:
            inn.balls_bowled = max(0, inn.balls_bowled - 1)
        if last_ball.is_wicket:
            inn.wickets = max(0, inn.wickets - 1)
        inn.is_completed = False
        if last_ball.batsman_id:
            inn.striker_player_id = last_ball.batsman_id
        if last_ball.non_striker_id:
            inn.non_striker_player_id = last_ball.non_striker_id
    m.status = "live"
    m.winner_team_id = None
    m.result_summary = None
    m.winner_team_id = None
    db.commit()
    state = build_match_state(db, match_id)
    await broadcast_match_state(match_id, state)
    return state


class MatchOverlayRequest(BaseModel):
    active_overlay: str = Field(..., pattern="^(score_bug|between_overs|scorecard|stinger|clean_feed)$")
    sponsor_text: Optional[str] = Field(None, max_length=120)
    custom_banner: Optional[str] = Field(None, max_length=160)


@router.post("/{match_id}/overlay")
async def set_match_broadcast_overlay(
    match_id: int,
    payload: MatchOverlayRequest,
    current_user: User = Depends(require_roles("super_admin", "org_admin", "broadcast_operator", "operator")),
    org: Organisation = Depends(get_current_organisation),
    _ent: dict = Depends(require_feature("broadcast_studio")),
    db: Session = Depends(get_db),
):
    m = db.query(Match).filter(Match.id == match_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Match not found")
    assert_tournament_in_org(db, m.tournament_id, org.id)
    m.active_overlay = payload.active_overlay
    m.overlay_payload_json = {
        "sponsor_text": payload.sponsor_text,
        "custom_banner": payload.custom_banner,
    }
    db.commit()
    state = build_match_state(db, match_id)
    await broadcast_match_state(match_id, state)
    return {"match_id": m.id, "active_overlay": m.active_overlay}


@router.get("/tournament/{tournament_id}/squads")
def get_clean_match_teams(
    tournament_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    """Return tournament teams and playing rosters cleanly without auction prices or purse telemetry."""
    if current_user:
        org = resolve_user_organisation(db, current_user)
        assert_tournament_in_org(db, tournament_id, org.id)
    else:
        t = db.query(Tournament).filter(Tournament.id == tournament_id, Tournament.is_public == True).first()
        if not t:
            raise HTTPException(status_code=404, detail="Tournament not found")

    teams = (
        db.query(Team)
        .filter(Team.tournament_id == tournament_id, Team.status == "approved")
        .order_by(Team.id.asc())
        .all()
    )
    return [
        {
            "id": t.id,
            "name": t.name,
            "short_name": t.short_name,
            "logo_url": t.logo_url,
            "primary_color": t.primary_color,
            "city": t.city,
            "roster": _team_roster(db, tournament_id, t.id),
        }
        for t in teams
    ]


@router.get("/tournament/{tournament_id}/points-table")
def get_points_table(tournament_id: int, db: Session = Depends(get_db)):
    teams = db.query(Team).filter(Team.tournament_id == tournament_id, Team.status == "approved").all()
    table = {
        t.id: {
            "team_id": t.id,
            "name": t.name,
            "short_name": t.short_name,
            "primary_color": t.primary_color,
            "played": 0,
            "won": 0,
            "lost": 0,
            "tied": 0,
            "points": 0,
            "runs_for": 0,
            "balls_faced": 0,
            "runs_against": 0,
            "balls_bowled": 0,
            "nrr": 0.0,
        }
        for t in teams
    }

    matches = db.query(Match).filter(Match.tournament_id == tournament_id, Match.status == "completed").all()
    for m in matches:
        for tid in (m.team_a_id, m.team_b_id):
            if tid in table:
                table[tid]["played"] += 1
        if m.winner_team_id and m.winner_team_id in table:
            loser = m.team_b_id if m.winner_team_id == m.team_a_id else m.team_a_id
            table[m.winner_team_id]["won"] += 1
            table[m.winner_team_id]["points"] += 2
            if loser in table:
                table[loser]["lost"] += 1
        else:
            for tid in (m.team_a_id, m.team_b_id):
                if tid in table:
                    table[tid]["tied"] += 1
                    table[tid]["points"] += 1

        inns = db.query(MatchInnings).filter(MatchInnings.match_id == m.id).all()
        for inn in inns:
            if inn.batting_team_id in table:
                table[inn.batting_team_id]["runs_for"] += inn.runs
                table[inn.batting_team_id]["balls_faced"] += inn.balls_bowled if inn.wickets < 10 else m.overs_limit * 6
            if inn.bowling_team_id in table:
                table[inn.bowling_team_id]["runs_against"] += inn.runs
                table[inn.bowling_team_id]["balls_bowled"] += inn.balls_bowled if inn.wickets < 10 else m.overs_limit * 6

    rows = list(table.values())
    for r in rows:
        rf_rate = (r["runs_for"] / (r["balls_faced"] / 6)) if r["balls_faced"] > 0 else 0.0
        ra_rate = (r["runs_against"] / (r["balls_bowled"] / 6)) if r["balls_bowled"] > 0 else 0.0
        r["nrr"] = round(rf_rate - ra_rate, 3)

    rows.sort(key=lambda x: (x["points"], x["nrr"]), reverse=True)
    return rows


async def _run_match_ws_loop(websocket: WebSocket, match_id: int, channel: str) -> None:
    try:
        db = SessionLocal()
        try:
            state = build_match_state(db, match_id)
        finally:
            db.close()
    except HTTPException:
        await websocket.close(code=4404, reason="Match not found")
        return

    accepted = await ws_manager.connect(match_id, websocket, channel=channel)
    if not accepted:
        await websocket.close(code=1013, reason="Room connection limit reached")
        return

    try:
        await websocket.send_json({"event": "match.sync", "data": state})
        while True:
            msg = await websocket.receive_text()
            if len(msg.encode("utf-8")) > settings.MAX_WS_MESSAGE_BYTES:
                await websocket.close(code=1009, reason="Message too large")
                break
            if msg == "ping":
                await websocket.send_text('{"event":"pong"}')
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await ws_manager.disconnect(match_id, websocket, channel=channel)


@ws_router.websocket("/ws/match/{match_id}")
async def match_websocket(websocket: WebSocket, match_id: int):
    db = SessionLocal()
    try:
        user = authenticate_websocket(websocket, db)
        if not user:
            await websocket.close(code=4401, reason="Authentication required")
            return
    finally:
        db.close()
    await _run_match_ws_loop(websocket, match_id, channel="match")


@ws_router.websocket("/ws/public/match/{match_id}")
async def public_match_websocket(websocket: WebSocket, match_id: int):
    await _run_match_ws_loop(websocket, match_id, channel="public_match")
