import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  FastForward,
  Gavel,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  TrendingUp,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Select, StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import type { Tournament } from "@/types";

export function AuctionOperatorPage() {
  const { push } = useToastStore();
  const { state, connected, connect } = useAuctionStore();
  const [tournamentId, setTournamentId] = useState<number>(1);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  useEffect(() => {
    connect(tournamentId);
  }, [tournamentId, connect]);

  useEffect(() => {
    if (!selectedTeamId && state?.teams?.length) {
      setSelectedTeamId(state.teams[0].id);
    }
  }, [state?.teams, selectedTeamId]);

  const callAction = async (label: string, path: string, body?: any) => {
    setBusyAction(label);
    try {
      await apiFetch(path, {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (err: any) {
      push({ title: `${label} Failed`, description: err.message, variant: "error" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleOperatorBid = async (teamId: number) => {
    await callAction("Bid", `/auction/${tournamentId}/bid`, {
      team_id: teamId,
      client_request_id: `op_${teamId}_${state?.current_player?.id}_${Date.now()}`,
    });
  };

  const player = state?.current_player;
  const waitingQueue = (state?.queue || []).filter((q) => q.status === "waiting");

  return (
    <div className="space-y-4">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
        <div className="flex items-center gap-3">
          <Gavel className="h-5 w-5 text-amber-400" />
          <span className="font-display text-xl font-bold uppercase tracking-wider text-white">
            Live Auction Console
          </span>
          <StatusPill status={state?.status || "idle"} />
          <span className="inline-flex items-center gap-1.5 text-xs">
            {connected ? (
              <span className="text-emerald-400 flex items-center gap-1"><Wifi className="h-3.5 w-3.5" /> Live Sync</span>
            ) : (
              <span className="text-amber-400 flex items-center gap-1"><WifiOff className="h-3.5 w-3.5" /> Reconnecting</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-400">
            Sold: <strong className="font-mono text-amber-300">{state?.stats.sold_count ?? 0}</strong> ·
            Unsold: <strong className="font-mono text-rose-400">{state?.stats.unsold_count ?? 0}</strong> ·
            Queue: <strong className="font-mono text-cyan-300">{waitingQueue.length}</strong>
          </span>
          <Select
            className="h-8 w-52 text-xs"
            value={tournamentId}
            onChange={(e) => setTournamentId(Number(e.target.value))}
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </div>
      </div>

      {/* Main 3-Column IPL Command Center */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* LEFT SECTION: Player Profile & Cricket Stats */}
        <Card className="lg:col-span-4 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-widest text-cyan-400">
              Lot Spotlight
            </span>
            {player?.category_name && (
              <span
                className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
                style={{
                  backgroundColor: `${player.category_color || "#00D4FF"}22`,
                  color: player.category_color || "#00D4FF",
                }}
              >
                {player.category_name}
              </span>
            )}
          </div>

          {player ? (
            <>
              <div className="flex items-center gap-4">
                <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} role={player.primary_role} size="lg" />
                <div>
                  <div className="font-mono text-xs text-cyan-400">{player.player_code} · {player.classification}</div>
                  <h2 className="font-display text-3xl font-bold leading-tight text-white">{player.full_name}</h2>
                  <div className="text-xs font-semibold text-purple-300">{player.primary_role}</div>
                  <div className="mt-1 text-xs text-slate-400">Base: <span className="font-mono text-white">{formatINR(player.base_price)}</span></div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div><span className="text-slate-400">Batting:</span> <span className="text-white">{player.batting_style}</span></div>
                <div><span className="text-slate-400">Bowling:</span> <span className="text-white">{player.bowling_style}</span></div>
                <div className="col-span-2"><span className="text-slate-400">Previous Teams:</span> <span className="text-slate-200">{player.previous_teams || "N/A"}</span></div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[
                  ["Matches", player.stats_json?.matches ?? 0],
                  ["Runs", player.stats_json?.runs ?? 0],
                  ["Wickets", player.stats_json?.wickets ?? 0],
                  ["Bat Avg", player.stats_json?.batting_avg ?? 0],
                  ["Strike Rate", player.stats_json?.strike_rate ?? 0],
                  ["Economy", player.stats_json?.economy ?? 0],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-center">
                    <div className="text-[10px] uppercase text-slate-400">{label}</div>
                    <div className="font-mono text-base font-bold text-white">{val}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-16 text-center text-sm text-slate-400">
              No player active. Click <strong>Start</strong> or <strong>Next Player</strong> below.
            </div>
          )}

          {/* Queue Quick Picker */}
          <div className="border-t border-slate-800 pt-3">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Up Next in Queue ({waitingQueue.length})
            </div>
            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
              {waitingQueue.slice(0, 12).map((q) => (
                <div
                  key={q.queue_id}
                  className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-xs"
                >
                  <div>
                    <span className="font-mono text-[10px] text-cyan-400 mr-2">{q.lot_number}</span>
                    <span className="font-medium text-white">{q.full_name}</span>
                    <span className="ml-1.5 text-[10px] text-slate-400">({q.primary_role})</span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[11px] text-cyan-300"
                    onClick={() => callAction("Select Player", `/auction/${tournamentId}/select-player`, { player_id: q.player_id })}
                  >
                    Bring Up
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* CENTRE SECTION: Live Bid Stage & Countdown */}
        <Card glow className="lg:col-span-4 p-6 flex flex-col justify-between items-center text-center relative overflow-hidden">
          <div className="w-full flex items-center justify-between text-xs">
            <span className="uppercase tracking-widest text-slate-400">Auction Stage</span>
            <span className="font-mono text-cyan-300">
              Next Increment: +{formatINR(state?.next_bid_increment ?? 0)}
            </span>
          </div>

          <div className="my-4 flex flex-col items-center gap-4 w-full">
            <CountdownRing
              remaining={state?.countdown_remaining ?? 0}
              total={state?.countdown_total ?? 30}
              size={132}
            />

            <div className="w-full rounded-2xl border border-amber-400/35 bg-gradient-to-b from-amber-500/15 to-slate-950/90 p-5">
              <div className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
                {state?.current_bid ? "Current Highest Bid" : player ? "Opening Base Price" : "Awaiting Lot"}
              </div>
              <motion.div
                key={state?.current_bid ?? player?.base_price ?? 0}
                initial={{ scale: 0.92, opacity: 0.7 }}
                animate={{ scale: 1, opacity: 1 }}
                className="mt-1 font-mono text-4xl sm:text-5xl font-bold text-white"
              >
                {player ? formatINR(state?.current_bid ?? player.base_price) : "—"}
              </motion.div>

              {state?.current_bidder_team ? (
                <div className="mt-4 inline-flex items-center gap-3 rounded-xl border border-white/15 bg-slate-950/90 px-4 py-2.5">
                  <TeamCrest
                    shortName={state.current_bidder_team.short_name}
                    logoUrl={state.current_bidder_team.logo_url}
                    primaryColor={state.current_bidder_team.primary_color}
                    size="sm"
                  />
                  <div className="text-left">
                    <div className="text-[10px] uppercase text-slate-400">Highest Bidder</div>
                    <div className="font-display text-lg font-bold text-amber-300">
                      {state.current_bidder_team.name}
                    </div>
                  </div>
                </div>
              ) : player ? (
                <div className="mt-3 text-xs text-slate-400">No bids placed yet — select a team to open bidding</div>
              ) : null}
            </div>
          </div>

          <AnimatePresence>
            {!player && state?.last_result && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className={`w-full rounded-xl border p-3 text-sm ${
                  state.last_result.status === "sold"
                    ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                    : "border-rose-500/40 bg-rose-500/15 text-rose-200"
                }`}
              >
                <strong>{state.last_result.player?.full_name}</strong> marked{" "}
                <strong>{state.last_result.status.toUpperCase()}</strong>
                {state.last_result.winning_team
                  ? ` to ${state.last_result.winning_team.name} (${formatINR(state.last_result.final_price)})`
                  : ""}
              </motion.div>
            )}
          </AnimatePresence>
        </Card>

        {/* RIGHT SECTION: Participating Teams (Floor Bidding) & Bid History */}
        <Card className="lg:col-span-4 p-5 flex flex-col gap-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-widest text-cyan-400">
                Franchises · Floor Bid Triggers
              </span>
              <span className="text-[10px] text-slate-400">Click Bid to record paddle</span>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {(state?.teams || []).map((t) => {
                const isHolding = state?.current_bidder_team?.id === t.id;
                const canAfford = t.remaining_purse >= (state?.next_bid_amount ?? 0);
                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTeamId(t.id)}
                    className={`flex items-center justify-between rounded-xl border p-2.5 transition-colors cursor-pointer ${
                      isHolding
                        ? "border-amber-400/60 bg-amber-400/10"
                        : selectedTeamId === t.id
                        ? "border-cyan-400/50 bg-slate-900"
                        : "border-slate-800 bg-slate-950/60"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">{t.name}</div>
                        <div className="font-mono text-[11px] text-emerald-400">
                          {formatINR(t.remaining_purse, true)} · {t.players_count} pl
                        </div>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant={isHolding ? "gold" : "primary"}
                      disabled={!player || state?.status !== "live" || isHolding || !canAfford || !!busyAction}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOperatorBid(t.id);
                      }}
                    >
                      {isHolding ? "LEADING" : `+ Bid`}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-800 pt-3 flex-1">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Recent Bids (Current Lot)
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {(state?.recent_bids || []).map((b) => (
                <div key={b.id} className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-1.5 text-xs">
                  <span className="font-medium text-slate-200">{b.team_name}</span>
                  <span className="font-mono font-bold text-amber-300">{formatINR(b.amount)}</span>
                </div>
              ))}
              {(!state?.recent_bids || state.recent_bids.length === 0) && (
                <div className="py-4 text-center text-xs text-slate-500">No bids on current player yet</div>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* BOTTOM CONTROLS DOCK */}
      <Card glow className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {state?.status === "idle" || state?.status === "completed" ? (
              <Button variant="success" size="lg" onClick={() => callAction("Start", `/auction/${tournamentId}/start`)}>
                <Play className="h-4 w-4" /> Start Bidding
              </Button>
            ) : state?.status === "paused" ? (
              <Button variant="success" size="lg" onClick={() => callAction("Resume", `/auction/${tournamentId}/resume`)}>
                <Play className="h-4 w-4" /> Resume
              </Button>
            ) : (
              <Button variant="outline" size="lg" onClick={() => callAction("Pause", `/auction/${tournamentId}/pause`)}>
                <Pause className="h-4 w-4" /> Pause
              </Button>
            )}

            <Button
              variant="primary"
              size="lg"
              disabled={!player || state?.status !== "live" || !selectedTeamId}
              onClick={() => selectedTeamId && handleOperatorBid(selectedTeamId)}
            >
              <TrendingUp className="h-4 w-4" /> Increase Bid ({formatINR(state?.next_bid_amount ?? 0, true)})
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="gold"
              size="lg"
              disabled={!player || !state?.current_bidder_team || !!busyAction}
              onClick={() => callAction("SOLD", `/auction/${tournamentId}/sold`)}
            >
              <CheckCircle2 className="h-5 w-5" /> DECLARE SOLD
            </Button>

            <Button
              variant="danger"
              size="lg"
              disabled={!player || !!busyAction}
              onClick={() => callAction("UNSOLD", `/auction/${tournamentId}/unsold`)}
            >
              <XCircle className="h-5 w-5" /> MARK UNSOLD
            </Button>

            <Button
              variant="outline"
              size="lg"
              disabled={!!busyAction}
              onClick={() => callAction("Undo", `/auction/${tournamentId}/undo`)}
            >
              <RotateCcw className="h-4 w-4" /> Undo
            </Button>

            <Button
              variant="purple"
              size="lg"
              disabled={!!busyAction}
              onClick={() => callAction("Next Player", `/auction/${tournamentId}/next-player`)}
            >
              {player ? <SkipForward className="h-4 w-4" /> : <FastForward className="h-4 w-4" />} Next Player
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
