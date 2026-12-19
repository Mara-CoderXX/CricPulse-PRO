import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Award,
  Gavel,
  MonitorPlay,
  Shield,
  Sparkles,
  Trophy,
  Wifi,
  WifiOff,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { Button, Card, StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import {
  BidPulseWave,
  SoldCelebrationGraphic,
  UnsoldStampGraphic,
} from "@/components/MotionScenes";
import type { Tournament } from "@/types";

export function LiveHubPage() {
  const { user } = useAuthStore();
  const { hasFeature } = useEntitlementStore();
  const { state, connected, connect } = useAuctionStore();

  const biddingEntitled = !user || hasFeature("auction_engine");
  const matchEntitled = !user || hasFeature("live_scoring");

  const [hubView, setHubView] = useState<"bidding" | "matches">(() =>
    !biddingEntitled && matchEntitled ? "matches" : "bidding"
  );

  const effectiveHub =
    !biddingEntitled && matchEntitled ? "matches" : !matchEntitled && biddingEntitled ? "bidding" : hubView;

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const activeTournament = tournaments[0];
  const tId = activeTournament?.id ?? null;

  useEffect(() => {
    if (activeTournament?.id && effectiveHub === "bidding") {
      connect(activeTournament.id);
    }
  }, [activeTournament?.id, effectiveHub, connect]);

  const { data: matches = [] } = useQuery({
    queryKey: ["livehub-matches", tId],
    queryFn: () => apiFetch<any[]>(`/matches?tournament_id=${tId}`),
    enabled: effectiveHub === "matches" && matchEntitled && !!tId,
  });

  const { data: pointsTable = [] } = useQuery({
    queryKey: ["livehub-points", tId],
    queryFn: () => apiFetch<any[]>(`/matches/tournament/${tId}/points-table`),
    enabled: effectiveHub === "matches" && matchEntitled && !!tId,
  });

  return (
    <div className="w-full flex-1 flex flex-col gap-6">
      {/* Clean Workspace Switcher & Banner */}
      <Card className="p-5 sm:p-7 space-y-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-600 dark:text-sky-300">
              <Sparkles className="h-3.5 w-3.5" />
              {activeTournament ? `${activeTournament.name} · ${activeTournament.city}` : "CricPulse Tournament Operations"}
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-bold text-theme-primary leading-tight">
              {effectiveHub === "bidding" ? "Bidding & Auction Hub" : "Match Centre & Standings"}
            </h1>
            <p className="text-sm text-theme-secondary">
              {effectiveHub === "bidding"
                ? "Real-time multi-team bidding floor, automated purse & squad guardrails, and dedicated auction stage telemetry."
                : "Independent match scheduling, ball-by-ball live scoring, NRR standings, and clean playing squads."}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {biddingEntitled && matchEntitled && (
                <div className="inline-flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setHubView("bidding")}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      effectiveHub === "bidding"
                        ? "bg-sky-600 text-white"
                        : "text-theme-secondary hover:text-theme-primary"
                    }`}
                  >
                    <Gavel className="h-3.5 w-3.5" /> Bidding View
                  </button>
                  <button
                    type="button"
                    onClick={() => setHubView("matches")}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      effectiveHub === "matches"
                        ? "bg-emerald-600 text-white"
                        : "text-theme-secondary hover:text-theme-primary"
                    }`}
                  >
                    <Trophy className="h-3.5 w-3.5" /> Match View
                  </button>
                </div>
              )}

              {effectiveHub === "bidding" && tId ? (
                <Link to={`/display/${tId}`}>
                  <Button variant="gold" size="sm">
                    <MonitorPlay className="h-4 w-4" /> Open Projector Display
                  </Button>
                </Link>
              ) : effectiveHub === "matches" ? (
                <Link to="/matches">
                  <Button variant="success" size="sm">
                    <Trophy className="h-4 w-4" /> Open Match Centre
                  </Button>
                </Link>
              ) : null}

              {!user ? (
                <Link to="/buyers">
                  <Button variant="outline" size="sm">
                    Explore Packages &amp; Demo <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              ) : (
                <Link
                  to={
                    effectiveHub === "matches"
                      ? "/matches"
                      : user.role_name === "super_admin" || user.role_name === "org_admin"
                      ? "/admin"
                      : user.role_name === "operator" || user.role_name === "auction_operator"
                      ? "/auction/operator"
                      : user.role_name === "team"
                      ? "/team"
                      : user.role_name === "player"
                      ? "/player"
                      : tId
                      ? `/tournament/${tId}`
                      : "/buyers"
                  }
                >
                  <Button variant="primary" size="sm">
                    Go to Workspace <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              )}
            </div>
          </div>

          {effectiveHub === "bidding" ? (
            <div className="grid grid-cols-2 gap-3 w-full lg:w-[24rem] shrink-0">
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Live Feed</div>
                <div className="mt-1 flex items-center gap-1.5 font-display text-lg font-bold">
                  {connected ? (
                    <>
                      <Wifi className="h-4 w-4 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">Synced</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-4 w-4 text-amber-500" />
                      <span className="text-amber-600 dark:text-amber-400">Connecting</span>
                    </>
                  )}
                </div>
              </div>
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Auction Status</div>
                <div className="mt-1.5">
                  <StatusPill status={state?.status || "idle"} />
                </div>
              </div>
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Players Sold</div>
                <div className="mt-1 font-mono text-xl font-bold text-amber-600 dark:text-amber-400">
                  {state?.stats.sold_count ?? 0}
                  <span className="text-xs font-normal text-theme-muted">
                    {" "}
                    / {(state?.stats.sold_count ?? 0) + (state?.stats.remaining_count ?? 0) + (state?.stats.unsold_count ?? 0)}
                  </span>
                </div>
              </div>
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Total Spent</div>
                <div className="mt-1 font-mono text-lg font-bold text-sky-600 dark:text-sky-400">
                  {formatINR(state?.stats.total_spent ?? 0, true)}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 w-full lg:w-[24rem] shrink-0">
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Total Fixtures</div>
                <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">{matches.length}</div>
              </div>
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Live Matches</div>
                <div className="mt-1 font-mono text-2xl font-bold text-sky-600 dark:text-sky-400">
                  {matches.filter((m) => m.status === "live").length}
                </div>
              </div>
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Completed</div>
                <div className="mt-1 font-mono text-2xl font-bold text-theme-primary">
                  {matches.filter((m) => m.status === "completed").length}
                </div>
              </div>
              <div className="surface-inset rounded-xl p-3.5">
                <div className="text-xs text-theme-muted">Teams Ranked</div>
                <div className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">{pointsTable.length}</div>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* VIEW 1: PURE BIDDING WORKSPACE HUB */}
      {effectiveHub === "bidding" && (
        <>
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8 p-6 flex flex-col justify-between">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Gavel className="h-5 w-5 text-sky-500" />
                  <h2 className="font-display text-xl font-bold text-theme-primary">Current Player On Auction</h2>
                </div>
                <StatusPill status={state?.status || "idle"} />
              </div>

              {state?.current_player ? (
                <motion.div
                  key={state.current_player.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="grid gap-6 md:grid-cols-[auto_1fr_auto] items-center my-auto"
                >
                  <PlayerAvatar
                    name={state.current_player.full_name}
                    photoUrl={state.current_player.photo_url}
                    role={state.current_player.primary_role}
                    size="xl"
                  />
                  <div className="space-y-3 min-w-0">
                    <div>
                      <span className="font-mono text-xs font-semibold text-sky-600 dark:text-sky-400">
                        {state.current_player.player_code} · {state.current_player.classification}
                      </span>
                      <h3 className="font-display text-2xl sm:text-3xl font-bold text-theme-primary">
                        {state.current_player.full_name}
                      </h3>
                      <p className="text-sm text-theme-secondary">
                        {state.current_player.primary_role} · {state.current_player.batting_style} · {state.current_player.bowling_style}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        ["Matches", state.current_player.stats_json?.matches ?? 0],
                        ["Runs", state.current_player.stats_json?.runs ?? 0],
                        ["Wickets", state.current_player.stats_json?.wickets ?? 0],
                        ["Strike Rate", state.current_player.stats_json?.strike_rate ?? 0],
                      ].map(([label, val]) => (
                        <div key={String(label)} className="surface-inset rounded-lg p-2.5 text-center">
                          <div className="text-xs text-theme-muted">{label}</div>
                          <div className="font-mono text-base font-bold text-theme-primary">{val}</div>
                        </div>
                      ))}
                    </div>

                    <div className="relative flex flex-wrap items-center gap-4 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
                      <BidPulseWave triggerKey={state.current_bid ?? 0} />
                      <div>
                        <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
                          {state.current_bid ? "Current Highest Bid" : "Base Price"}
                        </div>
                        <div className="font-mono text-2xl font-bold text-amber-700 dark:text-amber-300">
                          {formatINR(state.current_bid ?? state.current_player.base_price)}
                        </div>
                      </div>
                      {state.current_bidder_team && (
                        <div className="ml-auto flex items-center gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2">
                          <TeamCrest
                            shortName={state.current_bidder_team.short_name}
                            logoUrl={state.current_bidder_team.logo_url}
                            primaryColor={state.current_bidder_team.primary_color}
                            size="sm"
                          />
                          <div>
                            <div className="text-xs text-theme-muted">Holding Bid</div>
                            <div className="text-sm font-semibold text-theme-primary">{state.current_bidder_team.name}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-center">
                    <CountdownRing remaining={state.countdown_remaining} total={state.countdown_total} />
                  </div>
                </motion.div>
              ) : state?.last_result ? (
                state.last_result.status === "sold" ? (
                  <SoldCelebrationGraphic
                    compact
                    playerName={state.last_result.player?.full_name || "Player"}
                    playerPhoto={state.last_result.player?.photo_url}
                    playerRole={state.last_result.player?.primary_role}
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
                )
              ) : (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-color)] p-10 text-center my-auto">
                  <Activity className="h-9 w-9 text-theme-muted" />
                  <p className="mt-2 text-sm font-medium text-theme-primary">
                    Auction floor is ready. No player is currently on the block.
                  </p>
                  <p className="mt-1 text-xs text-theme-muted">
                    Operators can start the session from the Auction Console.
                  </p>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-4 p-6 flex flex-col">
              <h2 className="mb-4 font-display text-xl font-bold text-theme-primary">Live Bid Ticker</h2>
              <div className="space-y-2.5 flex-1 overflow-y-auto max-h-96 pr-1">
                {state?.recent_bids && state.recent_bids.length > 0 ? (
                  state.recent_bids.map((b, i) => (
                    <div
                      key={b.id}
                      className={`flex items-center justify-between rounded-lg border p-3 ${
                        i === 0 ? "border-amber-500/45 bg-amber-500/10" : "surface-inset"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: b.team_color }} />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-theme-primary truncate">{b.team_name}</div>
                          <div className="text-xs text-theme-muted capitalize">{b.bid_type}</div>
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold text-amber-600 dark:text-amber-300 shrink-0">
                        {formatINR(b.amount)}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="py-10 text-center text-xs text-theme-muted">
                    Bids placed during the active lot will stream here in real time.
                  </p>
                )}
              </div>
            </Card>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-theme-primary">Franchise Purse Standings</h2>
              <span className="text-xs text-theme-muted">{state?.teams.length ?? 0} Approved Teams</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {(state?.teams || []).map((t) => {
                const pct = t.initial_purse > 0 ? (t.remaining_purse / t.initial_purse) * 100 : 0;
                return (
                  <Card key={t.id} className="p-4">
                    <div className="flex items-center gap-3">
                      <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="md" />
                      <div className="min-w-0">
                        <div className="truncate font-display text-base font-bold text-theme-primary">{t.name}</div>
                        <div className="text-xs text-theme-muted">{t.players_count} Players Acquired</div>
                      </div>
                    </div>
                    <div className="mt-4 space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-theme-muted">Remaining Purse</span>
                        <span className="font-mono font-bold text-sky-600 dark:text-sky-400">{formatINR(t.remaining_purse, true)}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-500/20">
                        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, backgroundColor: t.primary_color }} />
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* VIEW 2: PURE MATCH CENTRE HUB (Zero auction pricing or purses) */}
      {effectiveHub === "matches" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold text-theme-primary">
                <Trophy className="h-5 w-5 text-emerald-500" /> Fixtures &amp; Live Scores
              </h2>
              <Link to="/matches">
                <Button size="sm" variant="outline">Manage Fixtures</Button>
              </Link>
            </div>
            {matches.length === 0 ? (
              <p className="py-10 text-center text-sm text-theme-muted">
                No fixtures scheduled yet. Open Match Centre to schedule tournament matches.
              </p>
            ) : (
              <div className="space-y-3">
                {matches.map((m) => (
                  <div key={m.id} className="surface-inset rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-sky-600 dark:text-sky-400">
                        Match #{m.match_number} · {m.overs_limit} overs
                      </span>
                      <StatusPill status={m.status} />
                    </div>
                    <div className="font-display text-lg font-bold text-theme-primary">{m.match_title}</div>
                    {(m.innings || []).map((inn: any) => (
                      <div key={inn.id} className="text-xs font-mono text-theme-secondary">
                        {inn.batting_team?.short_name}: {inn.runs}/{inn.wickets} ({inn.overs} ov) · CRR {inn.crr}
                      </div>
                    ))}
                    {m.result_summary && (
                      <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{m.result_summary}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="lg:col-span-5 p-6 overflow-x-auto">
            <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold text-theme-primary">
              <Award className="h-5 w-5 text-amber-500" /> Points Table &amp; NRR
            </h2>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-color)] text-theme-muted">
                <tr>
                  <th className="py-2">#</th>
                  <th className="py-2">Team</th>
                  <th className="py-2 text-center">P</th>
                  <th className="py-2 text-center">W</th>
                  <th className="py-2 text-center">NRR</th>
                  <th className="py-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {pointsTable.map((row: any, idx: number) => (
                  <tr key={row.team_id}>
                    <td className="py-2.5 font-mono text-theme-muted">{idx + 1}</td>
                    <td className="py-2.5 font-semibold text-theme-primary flex items-center gap-2">
                      <Shield className="h-3.5 w-3.5 shrink-0" style={{ color: row.primary_color }} />
                      {row.name}
                    </td>
                    <td className="py-2.5 text-center font-mono">{row.played}</td>
                    <td className="py-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400 font-semibold">{row.won}</td>
                    <td className="py-2.5 text-center font-mono">{row.nrr > 0 ? `+${row.nrr}` : row.nrr}</td>
                    <td className="py-2.5 text-right font-mono font-bold text-amber-600 dark:text-amber-400">{row.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}
