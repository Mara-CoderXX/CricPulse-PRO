import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  FastForward,
  Gavel,
  Keyboard,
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
import { useActiveTournament } from "@/lib/useActiveTournament";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Select, StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import {
  BidPulseWave,
  SoldCelebrationGraphic,
  StadiumLightSweep,
  UnsoldStampGraphic,
} from "@/components/MotionScenes";

export function AuctionOperatorPage() {
  const { push } = useToastStore();
  const { hasFeature, entitlements } = useEntitlementStore();
  const biddingEntitled = !entitlements || hasFeature("auction_engine");
  const { state, connected, isStale, connect } = useAuctionStore();
  const { tournaments, tournamentId, setTournamentId, isLoading: tournamentsLoading } =
    useActiveTournament(biddingEntitled);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pendingFinalAction, setPendingFinalAction] = useState<"sold" | "unsold" | null>(null);

  useEffect(() => {
    if (biddingEntitled && tournamentId !== null) {
      connect(tournamentId);
    }
  }, [tournamentId, biddingEntitled, connect]);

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === "b" || e.key === "B") {
        if (player && state?.status === "live" && selectedTeamId && !busyAction) {
          e.preventDefault();
          handleOperatorBid(selectedTeamId);
        }
      } else if (e.key === " ") {
        if (state?.status === "live" || state?.status === "paused") {
          e.preventDefault();
          callAction(state.status === "live" ? "Pause" : "Resume", `/auction/${tournamentId}/${state.status === "live" ? "pause" : "resume"}`);
        }
      } else if (e.key === "Escape") {
        setPendingFinalAction(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [player, state?.status, selectedTeamId, busyAction, tournamentId]);

  if (!biddingEntitled) {
    return (
      <Card className="mx-auto max-w-xl p-8 text-center space-y-3">
        <Gavel className="h-8 w-8 mx-auto text-amber-500" />
        <h1 className="font-display text-xl font-bold text-theme-primary">Bidding Module Not Enabled</h1>
        <p className="text-xs text-theme-muted">
          {entitlements?.unavailable_features?.auction_engine?.upgrade_suggestion ||
            "Your organisation's active commercial package does not include Player Auction & Bidding. Enable Bidding Studio or Auction Engine via Seller Control Centre."}
        </p>
      </Card>
    );
  }

  if (!tournamentsLoading && tournamentId === null) {
    return (
      <Card className="mx-auto max-w-xl p-8 text-center space-y-3">
        <Gavel className="h-8 w-8 mx-auto text-sky-500" />
        <h1 className="font-display text-xl font-bold text-theme-primary">No Tournament Ready Yet</h1>
        <p className="text-xs text-theme-muted">
          Create your organisation&apos;s first tournament in Setup / Admin or the Onboarding Wizard to open the Auction Console.
        </p>
      </Card>
    );
  }

  return (
    <div className="w-full flex-1 flex flex-col justify-between gap-4">
      {isStale && (
        <div className="rounded-xl border border-amber-500/45 bg-amber-500/12 px-4 py-2 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
            Live connection experienced a sequence gap or disconnect — state is being resynchronised from server.
          </span>
          <Button size="sm" variant="outline" onClick={() => tournamentId !== null && connect(tournamentId)}>
            Resync State
          </Button>
        </div>
      )}
      {/* Top Status Bar */}
      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Gavel className="h-5 w-5 text-amber-500 shrink-0" />
          <span className="font-display text-xl font-bold text-theme-primary">
            Live Auction Console
          </span>
          <StatusPill status={state?.status || "idle"} />
          <span className="inline-flex items-center gap-1.5 text-xs">
            {connected ? (
              <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1"><Wifi className="h-3.5 w-3.5" /> Live Sync</span>
            ) : (
              <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1"><WifiOff className="h-3.5 w-3.5" /> Reconnecting</span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs w-full sm:w-auto justify-between sm:justify-end">
          <span className="text-theme-muted font-medium">
            Sold: <strong className="font-mono text-amber-600 dark:text-amber-400">{state?.stats?.sold_count ?? 0}</strong> ·
            Unsold: <strong className="font-mono text-rose-600 dark:text-rose-400">{state?.stats?.unsold_count ?? 0}</strong> ·
            Queue: <strong className="font-mono text-sky-600 dark:text-sky-400">{waitingQueue.length}</strong>
          </span>
          <Select
            className="h-9 w-full sm:w-52 text-xs"
            value={tournamentId ?? ""}
            onChange={(e) => setTournamentId(Number(e.target.value))}
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </div>
      </Card>

      {/* Main 3-Column Fluid Command Center */}
      <div className="grid flex-1 gap-4 lg:grid-cols-12">
        {/* LEFT SECTION: Player Profile & Queue */}
        <Card className="lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-widest text-sky-500">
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
              <motion.div
                key={player.id}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-4"
              >
                <div className="flex items-center gap-4">
                  <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} role={player.primary_role} size="lg" />
                  <div>
                    <div className="font-mono text-xs text-sky-500">{player.player_code} · {player.classification}</div>
                    <h2 className="font-display text-[clamp(1.5rem,2.2vw,2.2rem)] font-bold leading-tight text-theme-primary">{player.full_name}</h2>
                    <div className="text-xs font-semibold text-purple-500">{player.primary_role}</div>
                    <div className="mt-1 text-xs text-theme-muted">Base: <span className="font-mono text-theme-primary">{formatINR(player.base_price)}</span></div>
                  </div>
                </div>

                <div className="surface-inset grid grid-cols-2 gap-2 text-xs rounded-xl p-3">
                  <div><span className="text-theme-muted">Batting:</span> <span className="text-theme-primary">{player.batting_style}</span></div>
                  <div><span className="text-theme-muted">Bowling:</span> <span className="text-theme-primary">{player.bowling_style}</span></div>
                  <div className="col-span-2"><span className="text-theme-muted">Previous Teams:</span> <span className="text-theme-secondary">{player.previous_teams || "N/A"}</span></div>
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
                    <div key={String(label)} className="surface-inset rounded-lg p-2.5 text-center">
                      <div className="text-[10px] uppercase text-theme-muted">{label}</div>
                      <div className="font-mono text-base font-bold text-theme-primary">{val}</div>
                    </div>
                  ))}
                </div>
              </motion.div>
            ) : (
              <div className="py-12 text-center text-sm text-theme-muted">
                No player active. Click <strong>Start Bidding</strong> or <strong>Next Player</strong> below.
              </div>
            )}
          </div>

          <div className="border-t border-[var(--border-color)] pt-3">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-theme-muted">
              Up Next in Queue ({waitingQueue.length})
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
              {waitingQueue.slice(0, 14).map((q) => (
                <div key={q.queue_id} className="surface-inset flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs">
                  <div>
                    <span className="font-mono text-[10px] text-sky-500 mr-2">{q.lot_number}</span>
                    <span className="font-medium text-theme-primary">{q.full_name}</span>
                    <span className="ml-1.5 text-[10px] text-theme-muted">({q.primary_role})</span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[11px] text-sky-500"
                    onClick={() => callAction("Select Player", `/auction/${tournamentId}/select-player`, { player_id: q.player_id })}
                  >
                    Bring Up
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* CENTRE SECTION: Live Bid Stage & Motion Result */}
        <Card glow className="lg:col-span-4 p-6 flex flex-col justify-between items-center text-center relative overflow-hidden">
          <StadiumLightSweep />
          <div className="relative w-full flex items-center justify-between text-xs">
            <span className="uppercase tracking-widest text-theme-muted">Auction Stage</span>
            <span className="font-mono text-sky-500 font-semibold">
              Next Increment: +{formatINR(state?.next_bid_increment ?? 0)}
            </span>
          </div>

          <div className="relative my-auto py-4 flex flex-col items-center gap-5 w-full">
            <CountdownRing
              remaining={state?.countdown_remaining ?? 0}
              total={state?.countdown_total ?? 30}
              size={142}
            />

            <div className="relative w-full rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
              {player && <BidPulseWave triggerKey={state?.current_bid ?? player.id} />}
              <div className="text-xs font-bold uppercase tracking-[0.2em] text-amber-600 dark:text-amber-300">
                {state?.current_bid ? "Current Highest Bid" : player ? "Opening Base Price" : "Awaiting Lot"}
              </div>
              <motion.div
                key={state?.current_bid ?? player?.base_price ?? 0}
                initial={{ scale: 0.9, opacity: 0.6 }}
                animate={{ scale: 1, opacity: 1 }}
                className="mt-1 font-mono text-[clamp(2rem,3.4vw,3.2rem)] font-bold text-theme-primary"
              >
                {player ? formatINR(state?.current_bid ?? player.base_price) : "—"}
              </motion.div>

              {state?.current_bidder_team ? (
                <motion.div
                  key={state.current_bidder_team.id}
                  initial={{ y: 8, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  className="mt-4 inline-flex items-center gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-2.5"
                >
                  <TeamCrest
                    shortName={state.current_bidder_team.short_name}
                    logoUrl={state.current_bidder_team.logo_url}
                    primaryColor={state.current_bidder_team.primary_color}
                    size="sm"
                  />
                  <div className="text-left">
                    <div className="text-[10px] uppercase text-theme-muted">Highest Bidder</div>
                    <div className="font-display text-lg font-bold text-amber-600 dark:text-amber-300">
                      {state.current_bidder_team.name}
                    </div>
                  </div>
                </motion.div>
              ) : player ? (
                <div className="mt-3 text-xs text-theme-muted">No bids placed yet — select a team to open bidding</div>
              ) : null}
            </div>

            <AnimatePresence>
              {!player && state?.last_result && (
                <div className="w-full">
                  {state.last_result.status === "sold" ? (
                    <SoldCelebrationGraphic
                      compact
                      playerName={state.last_result.player?.full_name || "Player"}
                      playerPhoto={state.last_result.player?.photo_url}
                      teamName={state.last_result.winning_team?.name}
                      teamShort={state.last_result.winning_team?.short_name}
                      teamLogo={state.last_result.winning_team?.logo_url}
                      teamColor={state.last_result.winning_team?.primary_color}
                      finalPrice={state.last_result.final_price}
                    />
                  ) : (
                    <UnsoldStampGraphic
                      compact
                      playerName={state.last_result.player?.full_name || "Player"}
                      playerPhoto={state.last_result.player?.photo_url}
                      basePrice={state.last_result.base_price}
                    />
                  )}
                </div>
              )}
            </AnimatePresence>
          </div>
        </Card>

        {/* RIGHT SECTION: Participating Teams & Bid History */}
        <Card className="lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-widest text-sky-500">
                Franchises · Floor Bid Triggers
              </span>
              <span className="text-[10px] text-theme-muted">Click Bid to record paddle</span>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {(state?.teams || []).map((t) => {
                const isHolding = state?.current_bidder_team?.id === t.id;
                const canAfford = t.remaining_purse >= (state?.next_bid_amount ?? 0);
                if (!biddingEntitled) {
    return (
      <Card className="mx-auto max-w-xl p-8 text-center space-y-3">
        <Gavel className="h-8 w-8 mx-auto text-amber-500" />
        <h1 className="font-display text-xl font-bold text-theme-primary">Bidding Module Not Enabled</h1>
        <p className="text-xs text-theme-muted">
          {entitlements?.unavailable_features?.auction_engine?.upgrade_suggestion ||
            "Your organisation's active commercial package does not include Player Auction & Bidding. Enable Bidding Studio or Auction Engine via Seller Control Centre."}
        </p>
      </Card>
    );
  }

  return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTeamId(t.id)}
                    className={`flex items-center justify-between rounded-xl border p-2.5 transition-colors cursor-pointer ${
                      isHolding
                        ? "border-amber-500/60 bg-amber-500/15"
                        : selectedTeamId === t.id
                        ? "border-sky-500/60 bg-sky-500/10"
                        : "surface-inset"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-theme-primary">{t.name}</div>
                        <div className="font-mono text-[11px] text-emerald-500">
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
                      {isHolding ? "LEADING" : "+ Bid"}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[var(--border-color)] pt-3 flex-1">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-widest text-theme-muted">
              Recent Bids (Current Lot)
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {(state?.recent_bids || []).map((b) => (
                <div key={b.id} className="surface-inset flex items-center justify-between rounded-lg px-3 py-1.5 text-xs">
                  <span className="font-medium text-theme-primary">{b.team_name}</span>
                  <span className="font-mono font-bold text-amber-500">{formatINR(b.amount)}</span>
                </div>
              ))}
              {(!state?.recent_bids || state.recent_bids.length === 0) && (
                <div className="py-4 text-center text-xs text-theme-muted">No bids on current player yet</div>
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
            {pendingFinalAction ? (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/60 bg-amber-500/15 px-3 py-1.5 text-xs">
                <span className="font-bold text-amber-200">
                  Confirm {pendingFinalAction.toUpperCase()} for {player?.full_name}?
                </span>
                <Button
                  size="sm"
                  variant={pendingFinalAction === "sold" ? "gold" : "danger"}
                  onClick={async () => {
                    const act = pendingFinalAction;
                    setPendingFinalAction(null);
                    await callAction(act.toUpperCase(), `/auction/${tournamentId}/${act}`);
                  }}
                >
                  Confirm
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPendingFinalAction(null)}>
                  Cancel (Esc)
                </Button>
              </div>
            ) : (
              <>
                <Button
                  variant="gold"
                  size="lg"
                  disabled={!player || !state?.current_bidder_team || !!busyAction}
                  onClick={() => setPendingFinalAction("sold")}
                >
                  <CheckCircle2 className="h-5 w-5" /> DECLARE SOLD
                </Button>

                <Button
                  variant="danger"
                  size="lg"
                  disabled={!player || !!busyAction}
                  onClick={() => setPendingFinalAction("unsold")}
                >
                  <XCircle className="h-5 w-5" /> MARK UNSOLD
                </Button>
              </>
            )}

            <Button variant="outline" size="lg" disabled={!!busyAction} onClick={() => callAction("Undo", `/auction/${tournamentId}/undo`)}>
              <RotateCcw className="h-4 w-4" /> Undo
            </Button>

            <Button variant="purple" size="lg" disabled={!!busyAction} onClick={() => callAction("Next Player", `/auction/${tournamentId}/next-player`)}>
              {player ? <SkipForward className="h-4 w-4" /> : <FastForward className="h-4 w-4" />} Next Player
            </Button>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2 text-[11px] text-theme-muted">
          <Keyboard className="h-3.5 w-3.5" /> Shortcuts: <code>B</code> Place Quick Bid · <code>Space</code> Pause/Resume · <code>Esc</code> Cancel Confirmation
        </div>
      </Card>
    </div>
  );
}
