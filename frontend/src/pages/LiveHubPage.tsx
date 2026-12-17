import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  Gavel,
  MonitorPlay,
  Shield,
  Sparkles,
  Trophy,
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
    <div className="space-y-6">
      {/* Hero Banner */}
      <Card glow className="relative overflow-hidden p-6 sm:p-8">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-cyan-500/15 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-purple-600/15 blur-3xl" />

        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              {activeTournament ? `${activeTournament.name} · ${activeTournament.city}` : "IPL-Style Auction Broadcast"}
            </div>
            <h1 className="font-display text-3xl font-bold tracking-wide text-white sm:text-5xl">
              LIVE CRICKET AUCTION{" "}
              <span className="bg-gradient-to-r from-cyan-400 via-purple-400 to-amber-400 bg-clip-text text-transparent">
                COMMAND HUB
              </span>
            </h1>
            <p className="text-sm text-slate-300 sm:text-base">
              Real-time multi-team bidding, automated purse &amp; squad engine, projector stadium display, and transparent OBS broadcast overlays engineered for offline LAN &amp; cloud tournaments.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to={`/display/${activeTournament?.id ?? 1}`}>
                <Button variant="gold" size="md">
                  <MonitorPlay className="h-4 w-4" /> Open Projector Display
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
                    ["super_admin", "tournament_admin", "registration_manager"].includes(user.role_name)
                      ? "/admin"
                      : ["auctioneer", "auction_operator"].includes(user.role_name)
                      ? "/auction/operator"
                      : ["team_owner", "team_bidder"].includes(user.role_name)
                      ? "/team"
                      : user.role_name === "broadcast_operator"
                      ? "/broadcast"
                      : "/player"
                  }
                >
                  <Button variant="primary" size="md">
                    Go to My Dashboard <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:w-[440px] lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Live Feed</div>
              <div className="mt-1 flex items-center gap-2 font-display text-xl font-bold">
                {connected ? (
                  <>
                    <Wifi className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-300">SYNCED</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-4 w-4 text-amber-400" />
                    <span className="text-amber-300">CONNECTING</span>
                  </>
                )}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Auction Status</div>
              <div className="mt-1.5">
                <StatusPill status={state?.status || "idle"} />
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Players Sold</div>
              <div className="mt-1 font-mono text-2xl font-bold text-amber-400">
                {state?.stats.sold_count ?? 0}
                <span className="text-xs font-normal text-slate-400">
                  {" "}
                  / {(state?.stats.sold_count ?? 0) + (state?.stats.remaining_count ?? 0) + (state?.stats.unsold_count ?? 0)}
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Spent</div>
              <div className="mt-1 font-mono text-xl font-bold text-cyan-300">
                {formatINR(state?.stats.total_spent ?? 0, true)}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Live On-The-Block Spotlight */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gavel className="h-5 w-5 text-cyan-400" />
              <h2 className="font-display text-xl font-bold uppercase tracking-wider text-white">
                Current Player On Auction
              </h2>
            </div>
            <StatusPill status={state?.status || "idle"} />
          </div>

          {state?.current_player ? (
            <div className="grid gap-6 md:grid-cols-[auto_1fr_auto] items-center">
              <PlayerAvatar
                name={state.current_player.full_name}
                photoUrl={state.current_player.photo_url}
                role={state.current_player.primary_role}
                size="xl"
              />
              <div className="space-y-3">
                <div>
                  <span className="font-mono text-xs font-semibold text-cyan-400">
                    {state.current_player.player_code} · {state.current_player.classification}
                  </span>
                  <h3 className="font-display text-3xl font-bold text-white">
                    {state.current_player.full_name}
                  </h3>
                  <p className="text-sm text-slate-300">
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
                    <div key={String(label)} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-center">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
                      <div className="font-mono text-base font-bold text-white">{val}</div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5">
                  <div>
                    <div className="text-[10px] uppercase tracking-widest text-amber-300/80">
                      {state.current_bid ? "Current Highest Bid" : "Base Price"}
                    </div>
                    <div className="font-mono text-2xl font-bold text-amber-300">
                      {formatINR(state.current_bid ?? state.current_player.base_price)}
                    </div>
                  </div>
                  {state.current_bidder_team && (
                    <div className="ml-auto flex items-center gap-2.5 rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2">
                      <TeamCrest
                        shortName={state.current_bidder_team.short_name}
                        logoUrl={state.current_bidder_team.logo_url}
                        primaryColor={state.current_bidder_team.primary_color}
                        size="sm"
                      />
                      <div>
                        <div className="text-[10px] uppercase text-slate-400">Holding Bid</div>
                        <div className="text-sm font-bold text-white">{state.current_bidder_team.name}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-center">
                <CountdownRing
                  remaining={state.countdown_remaining}
                  total={state.countdown_total}
                />
              </div>
            </div>
          ) : state?.last_result ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-950/60 p-8 text-center">
              <Trophy
                className={`h-12 w-12 ${
                  state.last_result.status === "sold" ? "text-amber-400" : "text-rose-400"
                }`}
              />
              <div className="mt-2 font-display text-2xl font-bold uppercase tracking-wider text-white">
                {state.last_result.player?.full_name} —{" "}
                <span className={state.last_result.status === "sold" ? "text-amber-400" : "text-rose-400"}>
                  {state.last_result.status.toUpperCase()}
                </span>
              </div>
              {state.last_result.status === "sold" && state.last_result.winning_team && (
                <p className="mt-1 text-sm text-slate-300">
                  Acquired by <strong className="text-white">{state.last_result.winning_team.name}</strong> for{" "}
                  <strong className="font-mono text-amber-300">{formatINR(state.last_result.final_price)}</strong>
                </p>
              )}
              <p className="mt-3 text-xs text-slate-400">Waiting for auctioneer to bring up the next player...</p>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-10 text-center">
              <Activity className="h-10 w-10 text-slate-500" />
              <p className="mt-2 text-sm font-medium text-slate-300">
                Auction floor is ready. No player is currently on the block.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Auctioneers &amp; operators can start the session from the Auction Console.
              </p>
            </div>
          )}
        </Card>

        {/* Recent Bid Ticker */}
        <Card className="p-6">
          <h2 className="mb-4 font-display text-xl font-bold uppercase tracking-wider text-white">
            Live Bid Ticker
          </h2>
          <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
            {state?.recent_bids && state.recent_bids.length > 0 ? (
              state.recent_bids.map((b, i) => (
                <div
                  key={b.id}
                  className={`flex items-center justify-between rounded-lg border p-3 ${
                    i === 0
                      ? "border-amber-400/50 bg-amber-400/10"
                      : "border-slate-800 bg-slate-950/60"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: b.team_color }}
                    />
                    <div>
                      <div className="text-sm font-semibold text-white">{b.team_name}</div>
                      <div className="text-[10px] uppercase text-slate-400">{b.bid_type}</div>
                    </div>
                  </div>
                  <div className="font-mono text-sm font-bold text-amber-300">
                    {formatINR(b.amount)}
                  </div>
                </div>
              ))
            ) : (
              <p className="py-10 text-center text-xs text-slate-400">
                Bids placed during the active lot will stream here in real time.
              </p>
            )}
          </div>
        </Card>
      </div>

      {/* Participating Franchises Purse Board */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold uppercase tracking-wider text-white">
            Franchise Purse Standings
          </h2>
          <span className="text-xs text-slate-400">{state?.teams.length ?? 0} Approved Franchises</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {(state?.teams || []).map((t) => {
            const pct = t.initial_purse > 0 ? (t.remaining_purse / t.initial_purse) * 100 : 0;
            return (
              <Card key={t.id} className="p-4 hover:border-cyan-500/40 transition-colors">
                <div className="flex items-center gap-3">
                  <TeamCrest
                    shortName={t.short_name}
                    logoUrl={t.logo_url}
                    primaryColor={t.primary_color}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="truncate font-display text-lg font-bold text-white">{t.name}</div>
                    <div className="text-xs text-slate-400">{t.players_count} Players Bought</div>
                  </div>
                </div>
                <div className="mt-4 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Remaining Purse</span>
                    <span className="font-mono font-bold text-cyan-300">{formatINR(t.remaining_purse, true)}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, backgroundColor: t.primary_color }}
                    />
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
