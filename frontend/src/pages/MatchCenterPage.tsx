import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowLeftRight,
  Award,
  CalendarPlus,
  MessageSquare,
  Play,
  RotateCcw,
  Shield,
  Trophy,
} from "lucide-react";
import { apiFetch, getAuthToken } from "@/lib/api";
import { getWsUrl } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, Select, StatusPill } from "@/components/ui/Primitives";
import type { Team, Tournament } from "@/types";

export function MatchCenterPage() {
  const { user, hasRole } = useAuthStore();
  const { push } = useToastStore();
  const canOperate = hasRole("super_admin", "operator");

  const [tab, setTab] = useState<"scorer" | "fixtures" | "squads" | "points">("scorer");
  const [tournamentId, setTournamentId] = useState(1);
  const [selectedMatchId, setSelectedMatchId] = useState<number | null>(null);

  // Fixture creation form
  const [fixtureForm, setFixtureForm] = useState({
    team_a_id: 0,
    team_b_id: 0,
    overs_limit: 20,
    venue: "",
  });

  // Toss & 2nd innings forms
  const [tossForm, setTossForm] = useState({
    toss_winner_id: 0,
    toss_decision: "bat",
    striker_player_id: 0,
    non_striker_player_id: 0,
    bowler_player_id: 0,
  });
  const [innings2Form, setInnings2Form] = useState({
    striker_player_id: 0,
    non_striker_player_id: 0,
    bowler_player_id: 0,
  });

  // Ball scorer controls
  const [commentaryInput, setCommentaryInput] = useState("");
  const [wicketMode, setWicketMode] = useState(false);
  const [wicketType, setWicketType] = useState("caught");
  const [newBatsmanId, setNewBatsmanId] = useState(0);
  const [nextBowlerId, setNextBowlerId] = useState(0);

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const { data: teams = [] } = useQuery({
    queryKey: ["match-squads", tournamentId],
    queryFn: () => apiFetch<any[]>(`/matches/tournament/${tournamentId}/squads`),
  });

  const { data: matches = [], refetch: refetchMatches } = useQuery({
    queryKey: ["matches", tournamentId],
    queryFn: () => apiFetch<any[]>(`/matches?tournament_id=${tournamentId}`),
  });

  const activeMatchId = selectedMatchId || matches[0]?.id || null;

  const { data: matchState, refetch: refetchMatch } = useQuery({
    queryKey: ["match-detail", activeMatchId],
    queryFn: () => apiFetch<any>(`/matches/${activeMatchId}`),
    enabled: !!activeMatchId,
  });

  const { data: pointsTable = [], refetch: refetchPoints } = useQuery({
    queryKey: ["points-table", tournamentId],
    queryFn: () => apiFetch<any[]>(`/matches/tournament/${tournamentId}/points-table`),
  });

  // Live WebSocket sync for active match
  useEffect(() => {
    if (!activeMatchId) return;
    const token = getAuthToken();
    const wsPath = token
      ? `/ws/match/${activeMatchId}?token=${encodeURIComponent(token)}`
      : `/ws/public/match/${activeMatchId}`;
    const ws = new WebSocket(getWsUrl(wsPath));
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.event === "match.updated" || msg.event === "match.sync") {
          refetchMatch();
          refetchMatches();
          refetchPoints();
        }
      } catch {
        // ignore
      }
    };
    return () => ws.close();
  }, [activeMatchId, refetchMatch, refetchMatches, refetchPoints]);

  useEffect(() => {
    if (teams.length >= 2 && !fixtureForm.team_a_id) {
      setFixtureForm((f) => ({ ...f, team_a_id: teams[0].id, team_b_id: teams[1].id }));
    }
  }, [teams, fixtureForm.team_a_id]);

  // Pre-fill toss & 2nd innings defaults when matchState changes
  useEffect(() => {
    if (matchState && matchState.status === "scheduled") {
      const ta = matchState.team_a;
      const tb = matchState.team_b;
      if (ta?.roster?.length >= 2 && tb?.roster?.length >= 1) {
        setTossForm({
          toss_winner_id: ta.id,
          toss_decision: "bat",
          striker_player_id: ta.roster[0].id,
          non_striker_player_id: ta.roster[1].id,
          bowler_player_id: tb.roster[0].id,
        });
      }
    }
    if (matchState && matchState.status === "innings_break" && matchState.innings?.length >= 1) {
      const inn1 = matchState.innings[0];
      const bat2Roster =
        inn1.bowling_team?.id === matchState.team_a?.id
          ? matchState.team_a?.roster || []
          : matchState.team_b?.roster || [];
      const bowl2Roster =
        inn1.batting_team?.id === matchState.team_a?.id
          ? matchState.team_a?.roster || []
          : matchState.team_b?.roster || [];
      if (bat2Roster.length >= 2 && bowl2Roster.length >= 1) {
        setInnings2Form({
          striker_player_id: bat2Roster[0].id,
          non_striker_player_id: bat2Roster[1].id,
          bowler_player_id: bowl2Roster[0].id,
        });
      }
    }
  }, [matchState?.id, matchState?.status]);

  const handleCreateFixture = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<any>("/matches", {
        method: "POST",
        body: JSON.stringify({
          tournament_id: tournamentId,
          team_a_id: Number(fixtureForm.team_a_id),
          team_b_id: Number(fixtureForm.team_b_id),
          overs_limit: Number(fixtureForm.overs_limit),
          venue: fixtureForm.venue || undefined,
        }),
      });
      push({ title: "Match Scheduled", description: created.match_title, variant: "success" });
      setSelectedMatchId(created.id);
      setTab("scorer");
      refetchMatches();
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const handleTossStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatchId) return;
    try {
      await apiFetch(`/matches/${activeMatchId}/toss-start`, {
        method: "POST",
        body: JSON.stringify(tossForm),
      });
      push({ title: "Match Live!", description: "1st Innings underway", variant: "gold" });
      refetchMatch();
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const recordBall = async (opts: {
    runs_off_bat?: number;
    extra_type?: string;
    extra_runs?: number;
    is_wicket?: boolean;
  }) => {
    if (!activeMatchId) return;
    try {
      await apiFetch(`/matches/${activeMatchId}/ball`, {
        method: "POST",
        body: JSON.stringify({
          runs_off_bat: opts.runs_off_bat ?? 0,
          extra_type: opts.extra_type ?? "none",
          extra_runs: opts.extra_runs ?? 0,
          is_wicket: opts.is_wicket ?? false,
          wicket_type: opts.is_wicket ? wicketType : undefined,
          new_batsman_id: opts.is_wicket && newBatsmanId ? Number(newBatsmanId) : undefined,
          commentary_text: commentaryInput || undefined,
        }),
      });
      setCommentaryInput("");
      setWicketMode(false);
      refetchMatch();
      refetchMatches();
      refetchPoints();
    } catch (err: any) {
      push({ title: "Scorer Error", description: err.message, variant: "error" });
    }
  };

  const currentInn = matchState?.innings?.find((i: any) => !i.is_completed) || matchState?.innings?.[matchState?.innings?.length - 1];
  const battingRoster =
    currentInn?.batting_team?.id === matchState?.team_a?.id
      ? matchState?.team_a?.roster || []
      : matchState?.team_b?.roster || [];
  const bowlingRoster =
    currentInn?.bowling_team?.id === matchState?.team_a?.id
      ? matchState?.team_a?.roster || []
      : matchState?.team_b?.roster || [];

  return (
    <div className="w-full space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl sm:text-3xl font-bold text-theme-primary">
            <Activity className="h-6 w-6 text-emerald-500 shrink-0" /> Match Management &amp; Live Commentary
          </h1>
          <p className="text-sm text-theme-muted mt-1">
            Schedule fixtures, manage playing squads, score ball-by-ball commentary, and track Points Table &amp; NRR
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <Select className="w-full sm:w-56" value={tournamentId} onChange={(e) => setTournamentId(Number(e.target.value))}>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
          {matches.length > 0 && (
            <Select className="w-full sm:w-64" value={activeMatchId ?? ""} onChange={(e) => setSelectedMatchId(Number(e.target.value))}>
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.match_title} ({m.status})
                </option>
              ))}
            </Select>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--border-color)] pb-3">
        {[
          { id: "scorer", label: "Live Scorer & Commentary" },
          { id: "fixtures", label: `Fixtures (${matches.length})` },
          { id: "squads", label: `Squads (${teams.length})` },
          { id: "points", label: "Points Table & NRR" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as any)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              tab === t.id
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40"
                : "text-theme-secondary hover:bg-sky-500/10"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: LIVE SCORER & COMMENTARY */}
      {tab === "scorer" && matchState && (
        <div className="space-y-6">
          {/* Broadcast TV Scorebug Header */}
          <Card glow className="scorebug-edge p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs font-bold uppercase text-sky-500">
                    MATCH #{matchState.match_number} · {matchState.overs_limit} OVERS
                  </span>
                  <StatusPill status={matchState.status} />
                </div>
                <h2 className="mt-1 font-display text-3xl font-bold uppercase text-theme-primary">
                  {matchState.match_title}
                </h2>
                <div className="text-xs text-theme-muted">{matchState.venue}</div>
              </div>

              {currentInn && (
                <motion.div
                  key={`${currentInn.runs}-${currentInn.wickets}-${currentInn.balls_bowled}`}
                  initial={{ scale: 0.96 }}
                  animate={{ scale: 1 }}
                  className="surface-inset rounded-2xl px-6 py-4 text-right"
                >
                  <div className="text-xs font-bold uppercase tracking-wider text-sky-500">
                    {currentInn.batting_team?.name} · Innings {currentInn.innings_number}
                  </div>
                  <div className="font-mono text-4xl font-bold text-theme-primary">
                    {currentInn.runs}/{currentInn.wickets}{" "}
                    <span className="text-xl text-theme-muted">({currentInn.overs} ov)</span>
                  </div>
                  <div className="mt-1 flex justify-end gap-4 font-mono text-xs text-theme-secondary">
                    <span>CRR: <strong>{currentInn.crr}</strong></span>
                    {currentInn.target_runs && (
                      <span>Target: <strong className="text-amber-500">{currentInn.target_runs}</strong> · RRR: <strong>{currentInn.rrr}</strong></span>
                    )}
                  </div>
                </motion.div>
              )}
            </div>

            {matchState.result_summary && (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/15 p-3 text-center font-display text-xl font-bold uppercase text-amber-500">
                <Trophy className="inline h-5 w-5 mr-2" /> {matchState.result_summary}
              </div>
            )}
          </Card>

          {/* Scheduled -> Toss & Start Innings */}
          {matchState.status === "scheduled" && canOperate && (
            <Card className="p-6 space-y-4">
              <h3 className="font-display text-xl font-bold uppercase text-theme-primary">
                Toss &amp; Opening Lineup
              </h3>
              <form onSubmit={handleTossStart} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <label className="mb-1 block text-xs text-theme-muted">Toss Winner</label>
                  <Select value={tossForm.toss_winner_id} onChange={(e) => setTossForm({ ...tossForm, toss_winner_id: Number(e.target.value) })}>
                    <option value={matchState.team_a.id}>{matchState.team_a.name}</option>
                    <option value={matchState.team_b.id}>{matchState.team_b.name}</option>
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-theme-muted">Decision</label>
                  <Select value={tossForm.toss_decision} onChange={(e) => setTossForm({ ...tossForm, toss_decision: e.target.value })}>
                    <option value="bat">Bat First</option>
                    <option value="bowl">Bowl First</option>
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-theme-muted">Opening Striker</label>
                  <Select value={tossForm.striker_player_id} onChange={(e) => setTossForm({ ...tossForm, striker_player_id: Number(e.target.value) })}>
                    {(matchState.team_a.roster || []).concat(matchState.team_b.roster || []).map((p: any) => (
                      <option key={p.id} value={p.id}>{p.full_name}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-theme-muted">Non-Striker</label>
                  <Select value={tossForm.non_striker_player_id} onChange={(e) => setTossForm({ ...tossForm, non_striker_player_id: Number(e.target.value) })}>
                    {(matchState.team_a.roster || []).concat(matchState.team_b.roster || []).map((p: any) => (
                      <option key={p.id} value={p.id}>{p.full_name}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-theme-muted">Opening Bowler</label>
                  <Select value={tossForm.bowler_player_id} onChange={(e) => setTossForm({ ...tossForm, bowler_player_id: Number(e.target.value) })}>
                    {(matchState.team_b.roster || []).concat(matchState.team_a.roster || []).map((p: any) => (
                      <option key={p.id} value={p.id}>{p.full_name}</option>
                    ))}
                  </Select>
                </div>
                <div className="sm:col-span-2 lg:col-span-5">
                  <Button type="submit" variant="gold" size="lg">
                    <Play className="h-4 w-4" /> Start 1st Innings
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {/* Innings Break -> Start 2nd Innings */}
          {matchState.status === "innings_break" && canOperate && (
            <Card className="p-6 space-y-4">
              <h3 className="font-display text-xl font-bold uppercase text-amber-500">
                Innings Break · Start 2nd Innings Chase
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <Select value={innings2Form.striker_player_id} onChange={(e) => setInnings2Form({ ...innings2Form, striker_player_id: Number(e.target.value) })}>
                  <option value={0}>Select Opening Striker</option>
                  {(matchState.team_b.roster || []).concat(matchState.team_a.roster || []).map((p: any) => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </Select>
                <Select value={innings2Form.non_striker_player_id} onChange={(e) => setInnings2Form({ ...innings2Form, non_striker_player_id: Number(e.target.value) })}>
                  <option value={0}>Select Non-Striker</option>
                  {(matchState.team_b.roster || []).concat(matchState.team_a.roster || []).map((p: any) => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </Select>
                <Select value={innings2Form.bowler_player_id} onChange={(e) => setInnings2Form({ ...innings2Form, bowler_player_id: Number(e.target.value) })}>
                  <option value={0}>Select Opening Bowler</option>
                  {(matchState.team_a.roster || []).concat(matchState.team_b.roster || []).map((p: any) => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </Select>
              </div>
              <Button
                variant="gold"
                onClick={async () => {
                  try {
                    await apiFetch(`/matches/${activeMatchId}/start-second-innings`, {
                      method: "POST",
                      body: JSON.stringify(innings2Form),
                    });
                    refetchMatch();
                  } catch (err: any) {
                    push({ title: "Error", description: err.message, variant: "error" });
                  }
                }}
              >
                Start 2nd Innings
              </Button>
            </Card>
          )}

          {/* Live Scorer Grid + Commentary */}
          {currentInn && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-5">
                {/* Active Crease Players */}
                <Card className="p-5 grid gap-4 sm:grid-cols-3">
                  {[
                    { role: "Striker *", player: currentInn.striker, type: "bat" },
                    { role: "Non-Striker", player: currentInn.non_striker, type: "bat" },
                    { role: "Bowler", player: currentInn.bowler, type: "bowl" },
                  ].map((slot) => (
                    <div key={slot.role} className="surface-inset rounded-xl p-3">
                      <div className="text-[10px] font-bold uppercase text-sky-500">{slot.role}</div>
                      <div className="font-display text-lg font-bold text-theme-primary">
                        {slot.player?.full_name || "Unassigned"}
                      </div>
                      {slot.player && slot.type === "bat" && (
                        <div className="font-mono text-xs text-theme-secondary">
                          {slot.player.batting.runs} ({slot.player.batting.balls}) · 4s:{slot.player.batting.fours} · 6s:{slot.player.batting.sixes}
                        </div>
                      )}
                      {slot.player && slot.type === "bowl" && (
                        <div className="font-mono text-xs text-theme-secondary">
                          {slot.player.bowling.overs} ov · {slot.player.bowling.runs}R · {slot.player.bowling.wickets}W
                        </div>
                      )}
                    </div>
                  ))}
                </Card>

                {/* Operator Scoring Controls */}
                {canOperate && matchState.status === "live" && (
                  <Card glow className="p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold uppercase text-theme-primary">
                        Ball-by-Ball Scoring Pad
                      </h3>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={async () => { await apiFetch(`/matches/${activeMatchId}/swap-strike`, { method: "POST" }); refetchMatch(); }}>
                          <ArrowLeftRight className="h-3.5 w-3.5" /> Swap Strike
                        </Button>
                        <Button size="sm" variant="outline" onClick={async () => { await apiFetch(`/matches/${activeMatchId}/undo-ball`, { method: "POST" }); refetchMatch(); }}>
                          <RotateCcw className="h-3.5 w-3.5" /> Undo Ball
                        </Button>
                        <Button size="sm" variant="danger" onClick={async () => { await apiFetch(`/matches/${activeMatchId}/end-innings`, { method: "POST" }); refetchMatch(); }}>
                          End Innings
                        </Button>
                      </div>
                    </div>

                    <Input
                      placeholder="Optional custom live commentary note for this delivery..."
                      value={commentaryInput}
                      onChange={(e) => setCommentaryInput(e.target.value)}
                    />

                    {/* Runs Buttons */}
                    <div className="grid grid-cols-6 gap-2">
                      {[0, 1, 2, 3, 4, 6].map((r) => (
                        <Button
                          key={r}
                          variant={r === 4 ? "primary" : r === 6 ? "gold" : "outline"}
                          size="lg"
                          onClick={() => recordBall({ runs_off_bat: r })}
                        >
                          {r}
                        </Button>
                      ))}
                    </div>

                    {/* Extras & Wicket */}
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" onClick={() => recordBall({ extra_type: "wide", extra_runs: 1 })}>Wide (+1)</Button>
                      <Button variant="outline" onClick={() => recordBall({ extra_type: "noball", extra_runs: 1 })}>No Ball (+1)</Button>
                      <Button variant="outline" onClick={() => recordBall({ extra_type: "bye", extra_runs: 1 })}>Bye (+1)</Button>
                      <Button variant="outline" onClick={() => recordBall({ extra_type: "legbye", extra_runs: 1 })}>Leg Bye (+1)</Button>
                      <Button variant="danger" onClick={() => setWicketMode((v) => !v)}>WICKET!</Button>
                    </div>

                    {wicketMode && (
                      <div className="surface-inset rounded-xl p-4 grid gap-3 sm:grid-cols-3">
                        <Select value={wicketType} onChange={(e) => setWicketType(e.target.value)}>
                          <option value="caught">Caught</option>
                          <option value="bowled">Bowled</option>
                          <option value="lbw">LBW</option>
                          <option value="run_out">Run Out</option>
                          <option value="stumped">Stumped</option>
                        </Select>
                        <Select value={newBatsmanId} onChange={(e) => setNewBatsmanId(Number(e.target.value))}>
                          <option value={0}>Select Incoming Batter</option>
                          {battingRoster.map((p: any) => (
                            <option key={p.id} value={p.id}>{p.full_name}</option>
                          ))}
                        </Select>
                        <Button variant="danger" onClick={() => recordBall({ is_wicket: true })}>
                          Confirm Wicket
                        </Button>
                      </div>
                    )}

                    {/* Change Bowler */}
                    <div className="flex items-center gap-2 border-t border-[var(--border-color)] pt-3">
                      <Select className="flex-1" value={nextBowlerId} onChange={(e) => setNextBowlerId(Number(e.target.value))}>
                        <option value={0}>Switch Bowler...</option>
                        {bowlingRoster.map((p: any) => (
                          <option key={p.id} value={p.id}>{p.full_name}</option>
                        ))}
                      </Select>
                      <Button
                        variant="purple"
                        disabled={!nextBowlerId}
                        onClick={async () => {
                          await apiFetch(`/matches/${activeMatchId}/change-bowler`, {
                            method: "POST",
                            body: JSON.stringify({ bowler_player_id: nextBowlerId }),
                          });
                          setNextBowlerId(0);
                          refetchMatch();
                        }}
                      >
                        Set Bowler
                      </Button>
                    </div>
                  </Card>
                )}
              </div>

              {/* Live Commentary Feed */}
              <Card className="lg:col-span-5 p-5 flex flex-col">
                <h3 className="mb-3 flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
                  <MessageSquare className="h-5 w-5 text-sky-500" /> Live Ball-by-Ball Commentary
                </h3>
                <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                  {(currentInn.recent_balls || []).length === 0 ? (
                    <p className="py-10 text-center text-xs text-theme-muted">No deliveries bowled yet.</p>
                  ) : (
                    currentInn.recent_balls.map((b: any) => (
                      <div key={b.id} className="surface-inset flex items-start gap-3 rounded-xl p-3 text-xs">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono font-bold ${
                            b.is_wicket
                              ? "bg-rose-500 text-white"
                              : b.runs_off_bat === 6
                              ? "bg-amber-400 text-slate-950"
                              : b.runs_off_bat === 4
                              ? "bg-sky-500 text-white"
                              : "bg-slate-500/20 text-theme-primary"
                          }`}
                        >
                          {b.is_wicket ? "W" : b.extra_type !== "none" ? b.extra_type[0].toUpperCase() : b.runs_off_bat}
                        </span>
                        <div>
                          <div className="font-mono text-[10px] font-bold text-sky-500">OVER {b.over_label}</div>
                          <p className="mt-0.5 text-theme-primary leading-relaxed">{b.commentary_text}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: FIXTURES & CREATE MATCH */}
      {tab === "fixtures" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {canOperate && (
            <Card className="lg:col-span-4 p-6 space-y-4">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
                <CalendarPlus className="h-5 w-5 text-sky-500" /> Schedule New Match
              </h2>
              <form onSubmit={handleCreateFixture} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs text-theme-muted">Team A</label>
                  <Select value={fixtureForm.team_a_id} onChange={(e) => setFixtureForm({ ...fixtureForm, team_a_id: Number(e.target.value) })}>
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-theme-muted">Team B</label>
                  <Select value={fixtureForm.team_b_id} onChange={(e) => setFixtureForm({ ...fixtureForm, team_b_id: Number(e.target.value) })}>
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs text-theme-muted">Overs</label>
                    <Input type="number" min={1} max={50} value={fixtureForm.overs_limit} onChange={(e) => setFixtureForm({ ...fixtureForm, overs_limit: Number(e.target.value) })} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-theme-muted">Ground / Venue</label>
                    <Input placeholder="Stadium" value={fixtureForm.venue} onChange={(e) => setFixtureForm({ ...fixtureForm, venue: e.target.value })} />
                  </div>
                </div>
                <Button type="submit" variant="gold" className="w-full">Schedule Fixture</Button>
              </form>
            </Card>
          )}

          <div className={`${canOperate ? "lg:col-span-8" : "lg:col-span-12"} grid gap-4 md:grid-cols-2`}>
            {matches.map((m) => (
              <Card key={m.id} className="p-5 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-sky-500">MATCH #{m.match_number} · {m.overs_limit} OV</span>
                  <StatusPill status={m.status} />
                </div>
                <div className="font-display text-2xl font-bold text-theme-primary">{m.match_title}</div>
                {m.result_summary && <div className="text-xs font-semibold text-amber-500">{m.result_summary}</div>}
                <Button size="sm" variant="primary" onClick={() => { setSelectedMatchId(m.id); setTab("scorer"); }}>
                  Open Match Center
                </Button>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: CLEAN MATCH SQUADS (Zero auction pricing or purse exposure) */}
      {tab === "squads" && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {teams.map((tm: any) => (
            <Card key={tm.id} className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 shrink-0" style={{ color: tm.primary_color || "#0ea5e9" }} />
                  <div className="font-display text-lg font-bold text-theme-primary">{tm.name}</div>
                </div>
                <span className="text-xs font-medium text-theme-muted">{(tm.roster || []).length} players</span>
              </div>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {(tm.roster || []).length === 0 ? (
                  <p className="text-xs text-theme-muted py-2">No players assigned to playing squad yet.</p>
                ) : (
                  tm.roster.map((p: any) => (
                    <div key={p.id} className="surface-inset rounded-lg px-3 py-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-theme-primary">{p.full_name}</span>
                      <span className="text-theme-muted capitalize">{p.primary_role}</span>
                    </div>
                  ))
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* TAB 4: POINTS TABLE & NRR */}
      {tab === "points" && (
        <Card className="overflow-x-auto p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-2xl font-bold uppercase text-theme-primary">
            <Award className="h-6 w-6 text-amber-500" /> Tournament Standings &amp; Net Run Rate
          </h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-color)] text-[11px] uppercase text-theme-muted">
              <tr>
                <th className="p-3">#</th>
                <th className="p-3">Team</th>
                <th className="p-3 text-center">P</th>
                <th className="p-3 text-center">W</th>
                <th className="p-3 text-center">L</th>
                <th className="p-3 text-center">T</th>
                <th className="p-3 text-center">NRR</th>
                <th className="p-3 text-right">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {pointsTable.map((row, idx) => (
                <tr key={row.team_id}>
                  <td className="p-3 font-mono font-bold text-theme-muted">{idx + 1}</td>
                  <td className="p-3 font-display text-base font-bold text-theme-primary flex items-center gap-2">
                    <Shield className="h-4 w-4" style={{ color: row.primary_color }} /> {row.name}
                  </td>
                  <td className="p-3 text-center font-mono">{row.played}</td>
                  <td className="p-3 text-center font-mono text-emerald-500 font-bold">{row.won}</td>
                  <td className="p-3 text-center font-mono text-rose-500">{row.lost}</td>
                  <td className="p-3 text-center font-mono">{row.tied}</td>
                  <td className="p-3 text-center font-mono">{row.nrr > 0 ? `+${row.nrr}` : row.nrr}</td>
                  <td className="p-3 text-right font-mono text-base font-bold text-amber-500">{row.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
