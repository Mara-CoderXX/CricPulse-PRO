import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Gavel, Trophy } from "lucide-react";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import { StadiumAtmosphere } from "@/components/StadiumAtmosphere";
import {
  BidPulseWave,
  SoldCelebrationGraphic,
  StadiumLightSweep,
  UnsoldStampGraphic,
} from "@/components/MotionScenes";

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
    <div className="stadium-bg relative h-screen w-screen overflow-hidden flex flex-col justify-between p-5 lg:p-8 select-none">
      <StadiumAtmosphere />
      <StadiumLightSweep />

      {/* Top Broadcast Header */}
      <div className="relative flex items-center justify-between border-b border-[var(--border-color)] pb-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-purple-600 shadow-lg">
            <Trophy className="h-7 w-7 text-white" />
          </div>
          <div>
            <h1 className="font-display text-[clamp(1.5rem,2.4vw,2.5rem)] font-bold uppercase tracking-wider text-theme-primary leading-none">
              {state?.tournament_name || "LIVE CRICKET AUCTION"}
            </h1>
            <div className="mt-1 text-xs uppercase tracking-[0.25em] text-sky-500 font-semibold">
              Official Stadium Auction Display
            </div>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider text-theme-muted">Auction Progress</div>
            <div className="font-mono text-base lg:text-lg font-bold text-theme-primary">
              <span className="text-amber-500">{state?.stats.sold_count ?? 0} Sold</span> ·{" "}
              <span className="text-rose-500">{state?.stats.unsold_count ?? 0} Unsold</span> ·{" "}
              <span className="text-sky-500">{state?.stats.remaining_count ?? 0} Left</span>
            </div>
          </div>
          <StatusPill status={connected ? state?.status || "idle" : "reconnecting"} />
        </div>
      </div>

      {/* Main Dynamic Stage */}
      <div className="relative my-auto flex-1 flex items-center py-4 min-h-0">
        <AnimatePresence mode="wait">
          {player ? (
            <motion.div
              key={`player-${player.id}`}
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 30 }}
              transition={{ duration: 0.35 }}
              className="grid w-full gap-6 lg:grid-cols-12 items-center"
            >
              {/* Player Card */}
              <div className="broadcast-card-glow lg:col-span-8 rounded-3xl p-6 lg:p-10 grid gap-6 md:grid-cols-[auto_1fr] items-center">
                <PlayerAvatar
                  name={player.full_name}
                  photoUrl={player.photo_url}
                  role={player.primary_role}
                  size="xl"
                  className="h-48 w-48 lg:h-60 lg:w-60"
                />
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-lg bg-sky-500/20 px-3 py-1 font-mono text-sm font-bold text-sky-500">
                      {player.player_code}
                    </span>
                    <span className="rounded-lg bg-purple-500/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-purple-500">
                      {player.classification} · {player.primary_role}
                    </span>
                  </div>
                  <h2 className="font-display text-[clamp(2.5rem,4.5vw,4.5rem)] font-bold uppercase tracking-wide text-theme-primary leading-none">
                    {player.full_name}
                  </h2>
                  <p className="text-base lg:text-lg text-theme-secondary">
                    {player.batting_style} · {player.bowling_style} · {player.city}
                  </p>

                  <div className="grid grid-cols-4 gap-3 pt-2">
                    {[
                      ["Matches", player.stats_json?.matches ?? 0],
                      ["Runs", player.stats_json?.runs ?? 0],
                      ["Wickets", player.stats_json?.wickets ?? 0],
                      ["Strike Rate", player.stats_json?.strike_rate ?? 0],
                    ].map(([lbl, v]) => (
                      <div key={String(lbl)} className="surface-inset rounded-xl p-3 text-center">
                        <div className="text-[11px] uppercase tracking-wider text-theme-muted">{lbl}</div>
                        <div className="font-mono text-2xl lg:text-3xl font-bold text-theme-primary">{v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Current Bid & Timer */}
              <div className="lg:col-span-4 space-y-4">
                <div className="broadcast-card-glow rounded-3xl p-6 lg:p-8 text-center flex flex-col items-center gap-4">
                  <CountdownRing
                    remaining={state?.countdown_remaining ?? 0}
                    total={state?.countdown_total ?? 30}
                    size={140}
                  />
                  <div className="relative w-full rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
                    <BidPulseWave triggerKey={state?.current_bid ?? 0} />
                    <div className="text-xs font-bold uppercase tracking-[0.25em] text-amber-600 dark:text-amber-300">
                      {state?.current_bid ? "Current Bid" : "Base Price"}
                    </div>
                    <motion.div
                      key={state?.current_bid ?? player.base_price}
                      initial={{ scale: 0.88 }}
                      animate={{ scale: 1 }}
                      className="mt-1 font-mono text-[clamp(2.2rem,3.6vw,3.5rem)] font-bold text-theme-primary"
                    >
                      {formatINR(state?.current_bid ?? player.base_price)}
                    </motion.div>
                  </div>

                  {state?.current_bidder_team && (
                    <motion.div
                      key={state.current_bidder_team.id}
                      initial={{ y: 10, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      className="surface-inset flex w-full items-center justify-center gap-3 rounded-2xl p-4"
                    >
                      <TeamCrest
                        shortName={state.current_bidder_team.short_name}
                        logoUrl={state.current_bidder_team.logo_url}
                        primaryColor={state.current_bidder_team.primary_color}
                        size="md"
                      />
                      <div className="text-left">
                        <div className="text-[11px] uppercase text-theme-muted">Holding Bid</div>
                        <div className="font-display text-2xl font-bold text-amber-600 dark:text-amber-300">
                          {state.current_bidder_team.name}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </div>

                <div className="broadcast-card rounded-2xl p-4 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-theme-muted">Recent Activity</div>
                  {(state?.recent_bids || []).slice(0, 3).map((b) => (
                    <div key={b.id} className="flex justify-between text-sm">
                      <span className="font-semibold text-theme-primary">{b.team_name}</span>
                      <span className="font-mono font-bold text-amber-500">{formatINR(b.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          ) : result ? (
            <div key={`res-${result.id}`} className="mx-auto w-full max-w-4xl">
              {result.status === "sold" ? (
                <SoldCelebrationGraphic
                  playerName={result.player?.full_name || "Player"}
                  playerPhoto={result.player?.photo_url}
                  playerRole={result.player?.primary_role}
                  teamName={result.winning_team?.name}
                  teamShort={result.winning_team?.short_name}
                  teamLogo={result.winning_team?.logo_url}
                  teamColor={result.winning_team?.primary_color}
                  finalPrice={result.final_price}
                />
              ) : (
                <UnsoldStampGraphic
                  playerName={result.player?.full_name || "Player"}
                  playerPhoto={result.player?.photo_url}
                  basePrice={result.base_price}
                />
              )}
            </div>
          ) : (
            <motion.div
              key="waiting"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="mx-auto max-w-2xl text-center space-y-4"
            >
              <motion.div animate={{ rotate: [0, -10, 10, 0] }} transition={{ duration: 2.5, repeat: Infinity }}>
                <Gavel className="mx-auto h-16 w-16 text-sky-500" />
              </motion.div>
              <h2 className="font-display text-4xl font-bold uppercase tracking-wider text-theme-primary">
                Next Player Coming Up Shortly
              </h2>
              <p className="text-theme-muted">Stay tuned for the upcoming auction lot.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Teams Ticker Strip */}
      <div className="relative grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 border-t border-[var(--border-color)] pt-3">
        {(state?.teams || []).map((t) => (
          <div key={t.id} className="broadcast-card flex items-center justify-between rounded-xl px-4 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="sm" />
              <div className="truncate font-display text-base font-bold text-theme-primary">{t.short_name}</div>
            </div>
            <div className="text-right">
              <div className="font-mono text-sm font-bold text-sky-500">{formatINR(t.remaining_purse, true)}</div>
              <div className="text-[10px] text-theme-muted">{t.players_count} Players</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
