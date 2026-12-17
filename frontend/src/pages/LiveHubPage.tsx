import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Gavel,
  MonitorPlay,
  Shield,
  Sparkles,
  Store,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { Button, Card, StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import {
  BidPulseWave,
  SoldCelebrationGraphic,
  StadiumLightSweep,
  UnsoldStampGraphic,
} from "@/components/MotionScenes";
import type { Tournament } from "@/types";

export function LiveHubPage() {
  const { user } = useAuthStore();
  const { state, connected, connect } = useAuctionStore();

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const activeTournament = tournaments[0];

  useEffect(() => {
    if (activeTournament?.id) {
      connect(activeTournament.id);
    }
  }, [activeTournament?.id, connect]);

  return (
    <div className="w-full flex-1 flex flex-col justify-between gap-6">
      {/* Dynamic Full-Width Hero Banner */}
      <Card glow className="relative overflow-hidden p-6 sm:p-8">
        <StadiumLightSweep />

        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/35 bg-sky-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-sky-600 dark:text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              {activeTournament ? `${activeTournament.name} · ${activeTournament.city}` : "IPL-Style Auction Broadcast"}
            </div>
            <h1 className="font-display text-[clamp(2rem,4vw,3.5rem)] font-bold tracking-wide text-theme-primary leading-tight">
              LIVE CRICKET AUCTION{" "}
              <span className="bg-gradient-to-r from-sky-500 via-purple-500 to-amber-500 bg-clip-text text-transparent">
                COMMAND HUB
              </span>
            </h1>
            <p className="text-sm text-theme-secondary sm:text-base">
              Real-time multi-team bidding, automated purse &amp; squad engine, projector stadium display, and motion-graphic OBS broadcast overlays.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to={`/display/${activeTournament?.id ?? 1}`}>
                <Button variant="gold" size="md">
                  <MonitorPlay className="h-4 w-4" /> Open Projector Display
                </Button>
              </Link>
              <Link to="/seller">
                <Button variant="outline" size="md">
                  <Store className="h-4 w-4" /> Plans &amp; Seller Store
                </Button>
              </Link>
              {!user ? (
                <>
                  <Link to="/register/team">
                    <Button variant="primary" size="md">
                      <Shield className="h-4 w-4" /> Register Team
                    </Button>
                  </Link>
                  <Link to="/register/player">
                    <Button variant="purple" size="md">
                      <Users className="h-4 w-4" /> Register Player
                    </Button>
                  </Link>
                </>
              ) : (
                <Link
                  to={
                    user.role_name === "super_admin"
                      ? "/admin"
                      : user.role_name === "operator"
                      ? "/auction/operator"
                      : user.role_name === "team"
                      ? "/team"
                      : user.role_name === "player"
                      ? "/player"
                      : "/display/1"
                  }
                >
                  <Button variant="primary" size="md">
                    Go to My Portal <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:w-[460px] lg:grid-cols-2 shrink-0">
            <div className="surface-inset rounded-xl p-4">
              <div className="text-[11px] uppercase tracking-wider text-theme-muted">Live Feed</div>
              <div className="mt-1 flex items-center gap-2 font-display text-xl font-bold">
                {connected ? (
                  <>
                    <Wifi className="h-4 w-4 text-emerald-500" />
                    <span className="text-emerald-500">SYNCED</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-4 w-4 text-amber-500" />
                    <span className="text-amber-500">CONNECTING</span>
                  </>
                )}
              </div>
            </div>
            <div className="surface-inset rounded-xl p-4">
              <div className="text-[11px] uppercase tracking-wider text-theme-muted">Auction Status</div>
              <div className="mt-1.5">
                <StatusPill status={state?.status || "idle"} />
              </div>
            </div>
            <div className="surface-inset rounded-xl p-4">
              <div className="text-[11px] uppercase tracking-wider text-theme-muted">Players Sold</div>
              <div className="mt-1 font-mono text-2xl font-bold text-amber-500">
                {state?.stats.sold_count ?? 0}
                <span className="text-xs font-normal text-theme-muted">
                  {" "}
                  / {(state?.stats.sold_count ?? 0) + (state?.stats.remaining_count ?? 0) + (state?.stats.unsold_count ?? 0)}
                </span>
              </div>
            </div>
            <div className="surface-inset rounded-xl p-4">
              <div className="text-[11px] uppercase tracking-wider text-theme-muted">Total Spent</div>
              <div className="mt-1 font-mono text-xl font-bold text-sky-500">
                {formatINR(state?.stats.total_spent ?? 0, true)}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Live On-The-Block Spotlight */}
      <div className="grid gap-6 lg:grid-cols-12 flex-1">
        <Card className="lg:col-span-8 p-6 flex flex-col justify-between">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gavel className="h-5 w-5 text-sky-500" />
              <h2 className="font-display text-xl font-bold uppercase tracking-wider text-theme-primary">
                Current Player On Auction
              </h2>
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
              <div className="space-y-3">
                <div>
                  <span className="font-mono text-xs font-semibold text-sky-500">
                    {state.current_player.player_code} · {state.current_player.classification}
                  </span>
                  <h3 className="font-display text-3xl sm:text-4xl font-bold text-theme-primary">
                    {state.current_player.full_name}
                  </h3>
                  <p className="text-sm text-theme-secondary">
                    {state.current_player.primary_role} · {state.current_player.batting_style} ·{" "}
                    {state.current_player.bowling_style}
                  </p>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {[
                    ["Matches", state.current_player.stats_json?.matches ?? 0],
                    ["Runs", state.current_player.stats_json?.runs ?? 0],
                    ["Wickets", state.current_player.stats_json?.wickets ?? 0],
                    ["SR", state.current_player.stats_json?.strike_rate ?? 0],
                  ].map(([label, val]) => (
                    <div key={String(label)} className="surface-inset rounded-lg p-2.5 text-center">
                      <div className="text-[10px] uppercase tracking-wider text-theme-muted">{label}</div>
                      <div className="font-mono text-base font-bold text-theme-primary">{val}</div>
                    </div>
                  ))}
                </div>

                <div className="relative flex flex-wrap items-center gap-4 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
                  <BidPulseWave triggerKey={state.current_bid ?? 0} />
                  <div>
                    <div className="text-[10px] uppercase tracking-widest text-amber-600 dark:text-amber-300">
                      {state.current_bid ? "Current Highest Bid" : "Base Price"}
                    </div>
                    <div className="font-mono text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-300">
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
                        <div className="text-[10px] uppercase text-theme-muted">Holding Bid</div>
                        <div className="text-sm font-bold text-theme-primary">{state.current_bidder_team.name}</div>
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
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-color)] p-12 text-center my-auto">
              <Activity className="h-10 w-10 text-theme-muted" />
              <p className="mt-2 text-sm font-medium text-theme-primary">
                Auction floor is ready. No player is currently on the block.
              </p>
              <p className="mt-1 text-xs text-theme-muted">
                Operators can start the session from the Auction Console.
              </p>
            </div>
          )}
        </Card>

        {/* Recent Bid Ticker */}
        <Card className="lg:col-span-4 p-6 flex flex-col">
          <h2 className="mb-4 font-display text-xl font-bold uppercase tracking-wider text-theme-primary">
            Live Bid Ticker
          </h2>
          <div className="space-y-2.5 flex-1 overflow-y-auto pr-1">
            {state?.recent_bids && state.recent_bids.length > 0 ? (
              state.recent_bids.map((b, i) => (
                <motion.div
                  key={b.id}
                  initial={{ x: 20, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  className={`flex items-center justify-between rounded-lg border p-3 ${
                    i === 0
                      ? "border-amber-500/50 bg-amber-500/10"
                      : "surface-inset"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: b.team_color }} />
                    <div>
                      <div className="text-sm font-semibold text-theme-primary">{b.team_name}</div>
                      <div className="text-[10px] uppercase text-theme-muted">{b.bid_type}</div>
                    </div>
                  </div>
                  <div className="font-mono text-sm font-bold text-amber-600 dark:text-amber-300">
                    {formatINR(b.amount)}
                  </div>
                </motion.div>
              ))
            ) : (
              <p className="py-10 text-center text-xs text-theme-muted">
                Bids placed during the active lot will stream here in real time.
              </p>
            )}
          </div>
        </Card>
      </div>

      {/* Participating Franchises Purse Board */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold uppercase tracking-wider text-theme-primary">
            Franchise Purse Standings
          </h2>
          <span className="text-xs text-theme-muted">{state?.teams.length ?? 0} Approved Franchises</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {(state?.teams || []).map((t) => {
            const pct = t.initial_purse > 0 ? (t.remaining_purse / t.initial_purse) * 100 : 0;
            return (
              <Card key={t.id} className="p-4 hover:border-sky-500/50 transition-colors">
                <div className="flex items-center gap-3">
                  <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="md" />
                  <div className="min-w-0">
                    <div className="truncate font-display text-lg font-bold text-theme-primary">{t.name}</div>
                    <div className="text-xs text-theme-muted">{t.players_count} Players Bought</div>
                  </div>
                </div>
                <div className="mt-4 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-theme-muted">Remaining Purse</span>
                    <span className="font-mono font-bold text-sky-500">{formatINR(t.remaining_purse, true)}</span>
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
    </div>
  );
}
