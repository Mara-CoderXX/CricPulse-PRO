import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Gavel, Trophy, XCircle } from "lucide-react";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";

export function PublicDisplayPage() {
  const { tournamentId } = useParams();
  const tId = Number(tournamentId || 1);
  const { state, connected, connect } = useAuctionStore();

  useEffect(() => {
    connect(tId);
  }, [tId, connect]);

  const player = state?.current_player;
  const result = !player ? state?.last_result : null;

  return (
    <div className="stadium-bg min-h-screen flex flex-col justify-between p-6 lg:p-10 text-white select-none">
      {/* Top Broadcast Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-purple-600 shadow-glow-blue">
            <Trophy className="h-7 w-7 text-white" />
          </div>
          <div>
            <h1 className="font-display text-3xl font-bold uppercase tracking-wider text-white">
              {state?.tournament_name || "LIVE CRICKET AUCTION"}
            </h1>
            <div className="text-xs uppercase tracking-[0.25em] text-cyan-400">
              Official Stadium Auction Display
            </div>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Auction Progress</div>
            <div className="font-mono text-lg font-bold text-white">
              <span className="text-amber-400">{state?.stats.sold_count ?? 0} Sold</span> ·{" "}
              <span className="text-rose-400">{state?.stats.unsold_count ?? 0} Unsold</span> ·{" "}
              <span className="text-cyan-300">{state?.stats.remaining_count ?? 0} Left</span>
            </div>
          </div>
          <StatusPill status={connected ? state?.status || "idle" : "reconnecting"} />
        </div>
      </div>

      {/* Main Stage */}
      <div className="my-auto py-8">
        <AnimatePresence mode="wait">
          {player ? (
            <motion.div
              key={`player-${player.id}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              className="grid gap-8 lg:grid-cols-12 items-center"
            >
              {/* Player Card */}
              <div className="broadcast-card-glow lg:col-span-8 rounded-3xl p-8 grid gap-8 md:grid-cols-[auto_1fr] items-center">
                <PlayerAvatar
                  name={player.full_name}
                  photoUrl={player.photo_url}
                  role={player.primary_role}
                  size="xl"
                  className="h-56 w-56"
                />
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-lg bg-cyan-500/20 px-3 py-1 font-mono text-sm font-bold text-cyan-300">
                      {player.player_code}
                    </span>
                    <span className="rounded-lg bg-purple-500/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-purple-300">
                      {player.classification} · {player.primary_role}
                    </span>
                  </div>
                  <h2 className="font-display text-5xl lg:text-6xl font-bold uppercase tracking-wide text-white">
                    {player.full_name}
                  </h2>
                  <p className="text-base text-slate-300">
                    {player.batting_style} · {player.bowling_style} · {player.city}
                  </p>

                  <div className="grid grid-cols-4 gap-3 pt-2">
                    {[
                      ["Matches", player.stats_json?.matches ?? 0],
                      ["Runs", player.stats_json?.runs ?? 0],
                      ["Wickets", player.stats_json?.wickets ?? 0],
                      ["Strike Rate", player.stats_json?.strike_rate ?? 0],
                    ].map(([lbl, v]) => (
                      <div key={String(lbl)} className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-center">
                        <div className="text-[11px] uppercase tracking-wider text-slate-400">{lbl}</div>
                        <div className="font-mono text-2xl font-bold text-white">{v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Current Bid & Timer */}
              <div className="lg:col-span-4 space-y-5">
                <div className="broadcast-card-glow rounded-3xl p-8 text-center flex flex-col items-center gap-5">
                  <CountdownRing
                    remaining={state?.countdown_remaining ?? 0}
                    total={state?.countdown_total ?? 30}
                    size={150}
                  />
                  <div className="w-full rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5">
                    <div className="text-xs font-bold uppercase tracking-[0.25em] text-amber-300">
                      {state?.current_bid ? "Current Bid" : "Base Price"}
                    </div>
                    <motion.div
                      key={state?.current_bid ?? player.base_price}
                      initial={{ scale: 0.9 }}
                      animate={{ scale: 1 }}
                      className="mt-1 font-mono text-5xl font-bold text-white"
                    >
                      {formatINR(state?.current_bid ?? player.base_price)}
                    </motion.div>
                  </div>

                  {state?.current_bidder_team && (
                    <div className="flex w-full items-center justify-center gap-3 rounded-2xl border border-white/15 bg-slate-950/90 p-4">
                      <TeamCrest
                        shortName={state.current_bidder_team.short_name}
                        logoUrl={state.current_bidder_team.logo_url}
                        primaryColor={state.current_bidder_team.primary_color}
                        size="md"
                      />
                      <div className="text-left">
                        <div className="text-[11px] uppercase text-slate-400">Holding Bid</div>
                        <div className="font-display text-2xl font-bold text-amber-300">
                          {state.current_bidder_team.name}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Recent Bid Activity */}
                <div className="broadcast-card rounded-2xl p-4 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Recent Activity</div>
                  {(state?.recent_bids || []).slice(0, 4).map((b) => (
                    <div key={b.id} className="flex justify-between text-sm">
                      <span className="font-semibold text-white">{b.team_name}</span>
                      <span className="font-mono font-bold text-amber-300">{formatINR(b.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          ) : result ? (
            <motion.div
              key={`res-${result.id}`}
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={`mx-auto max-w-4xl rounded-3xl border-2 p-12 text-center shadow-2xl ${
                result.status === "sold"
                  ? "border-amber-400 bg-gradient-to-br from-amber-500/20 via-slate-900 to-purple-950/80 shadow-glow-gold"
                  : "border-rose-500/60 bg-gradient-to-br from-rose-950/40 via-slate-900 to-slate-950"
              }`}
            >
              <div className="mb-4 flex justify-center">
                {result.status === "sold" ? (
                  <Trophy className="h-20 w-20 text-amber-400" />
                ) : (
                  <XCircle className="h-20 w-20 text-rose-400" />
                )}
              </div>
              <div
                className={`font-display text-6xl font-bold uppercase tracking-[0.2em] ${
                  result.status === "sold" ? "text-amber-400" : "text-rose-400"
                }`}
              >
                {result.status.toUpperCase()}
              </div>
              <div className="mt-4 font-display text-4xl font-bold text-white">
                {result.player?.full_name}
              </div>
              {result.status === "sold" && result.winning_team && (
                <div className="mt-6 inline-flex items-center gap-4 rounded-2xl border border-amber-400/40 bg-slate-950/90 px-8 py-4">
                  <TeamCrest
                    shortName={result.winning_team.short_name}
                    logoUrl={result.winning_team.logo_url}
                    primaryColor={result.winning_team.primary_color}
                    size="md"
                  />
                  <div className="text-left">
                    <div className="text-xs uppercase text-slate-400">Acquired By {result.winning_team.name}</div>
                    <div className="font-mono text-3xl font-bold text-amber-300">
                      {formatINR(result.final_price)}
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <div className="mx-auto max-w-2xl text-center space-y-4 py-16">
              <Gavel className="mx-auto h-16 w-16 text-cyan-400" />
              <h2 className="font-display text-4xl font-bold uppercase tracking-wider text-white">
                Next Player Coming Up Shortly
              </h2>
              <p className="text-slate-400">Stay tuned for the upcoming auction lot.</p>
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Teams Ticker Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 border-t border-slate-800/80 pt-4">
        {(state?.teams || []).map((t) => (
          <div key={t.id} className="broadcast-card flex items-center justify-between rounded-xl px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="sm" />
              <div className="truncate font-display text-base font-bold text-white">{t.short_name}</div>
            </div>
            <div className="text-right">
              <div className="font-mono text-sm font-bold text-cyan-300">{formatINR(t.remaining_purse, true)}</div>
              <div className="text-[10px] text-slate-400">{t.players_count} Players</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
