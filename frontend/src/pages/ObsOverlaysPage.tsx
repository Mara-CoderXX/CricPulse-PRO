import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import {
  BidPulseWave,
  SoldCelebrationGraphic,
  UnsoldStampGraphic,
} from "@/components/MotionScenes";

export function ObsOverlayPage({
  mode,
}: {
  mode: "intro" | "live" | "sold" | "unsold" | "team" | "summary";
}) {
  const { tournamentId, teamId } = useParams();
  const tId = Number(tournamentId || 1);
  const { state, connect } = useAuctionStore();

  useEffect(() => {
    document.body.classList.add("obs-mode");
    document.documentElement.style.background = "transparent";
    connect(tId);
    return () => {
      document.body.classList.remove("obs-mode");
      document.documentElement.style.background = "";
    };
  }, [tId, connect]);

  const player = state?.current_player;
  const lastResult = state?.last_result;
  const targetTeamId = teamId ? Number(teamId) : state?.overlay_team_id || state?.teams?.[0]?.id;
  const team = state?.teams.find((t) => t.id === targetTeamId);

  return (
    <div className="overlay-transparent fixed inset-0 overflow-hidden p-10 flex flex-col justify-end pointer-events-none select-none">
      {/* OVERLAY 1: PLAYER INTRODUCTION */}
      <AnimatePresence mode="wait">
        {mode === "intro" && player && (
          <motion.div
            key={`intro-${player.id}`}
            initial={{ x: -120, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -80, opacity: 0 }}
            transition={{ type: "spring", stiffness: 180, damping: 20 }}
            className="relative overflow-hidden max-w-4xl rounded-2xl border-2 border-cyan-400/75 bg-gradient-to-r from-[#040712]/95 via-[#0F172A]/95 to-[#1E1B4B]/95 p-6 shadow-2xl"
          >
            <motion.div
              animate={{ x: ["-100%", "220%"] }}
              transition={{ duration: 2.5, repeat: Infinity, repeatDelay: 2 }}
              className="pointer-events-none absolute inset-y-0 w-32 skew-x-12 bg-gradient-to-r from-transparent via-cyan-400/20 to-transparent"
            />
            <div className="relative flex items-center gap-6">
              <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} role={player.primary_role} size="xl" className="h-36 w-36" />
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-3">
                  <span className="rounded bg-cyan-400 px-2.5 py-0.5 font-mono text-xs font-bold text-slate-950">
                    {player.player_code}
                  </span>
                  <span className="text-xs font-bold uppercase tracking-widest text-purple-300">
                    {player.primary_role} · {player.classification}
                  </span>
                </div>
                <h1 className="font-display text-5xl font-bold uppercase tracking-wide text-white">
                  {player.full_name}
                </h1>
                <div className="flex gap-6 pt-1 font-mono text-sm text-slate-200">
                  <span>BASE: <strong className="text-amber-300">{formatINR(player.base_price)}</strong></span>
                  <span>MAT: <strong>{player.stats_json?.matches ?? 0}</strong></span>
                  <span>RUNS: <strong>{player.stats_json?.runs ?? 0}</strong></span>
                  <span>WKTS: <strong>{player.stats_json?.wickets ?? 0}</strong></span>
                  <span>SR: <strong>{player.stats_json?.strike_rate ?? 0}</strong></span>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* OVERLAY 2: LIVE BIDDING LOWER-THIRD */}
        {mode === "live" && player && (
          <motion.div
            key={`live-${player.id}`}
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="relative flex items-center justify-between gap-6 rounded-2xl border-2 border-cyan-400/75 bg-gradient-to-r from-[#040712]/95 via-[#0B132B]/95 to-[#040712]/95 px-7 py-4 shadow-2xl"
          >
            <BidPulseWave triggerKey={state?.current_bid ?? 0} />
            <div className="flex items-center gap-4">
              <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} size="md" />
              <div>
                <div className="font-mono text-xs font-bold text-cyan-400">{player.player_code} · {player.primary_role}</div>
                <div className="font-display text-3xl font-bold uppercase text-white">{player.full_name}</div>
              </div>
            </div>

            <div className="flex items-center gap-8">
              <div className="text-right">
                <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                  {state?.current_bid ? "Current Bid" : "Base Price"}
                </div>
                <motion.div
                  key={state?.current_bid ?? player.base_price}
                  initial={{ scale: 0.9 }}
                  animate={{ scale: 1 }}
                  className="font-mono text-4xl font-bold text-white"
                >
                  {formatINR(state?.current_bid ?? player.base_price)}
                </motion.div>
              </div>

              {state?.current_bidder_team && (
                <motion.div
                  key={state.current_bidder_team.id}
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="flex items-center gap-3 rounded-xl border border-amber-400/40 bg-amber-400/15 px-4 py-2"
                >
                  <TeamCrest
                    shortName={state.current_bidder_team.short_name}
                    logoUrl={state.current_bidder_team.logo_url}
                    primaryColor={state.current_bidder_team.primary_color}
                    size="sm"
                  />
                  <div className="font-display text-2xl font-bold text-amber-300">
                    {state.current_bidder_team.name}
                  </div>
                </motion.div>
              )}

              <CountdownRing
                remaining={state?.countdown_remaining ?? 0}
                total={state?.countdown_total ?? 30}
                size={84}
              />
            </div>
          </motion.div>
        )}

        {/* OVERLAY 3: SOLD ANIMATION */}
        {mode === "sold" && lastResult?.status === "sold" && (
          <div key={`sold-${lastResult.id}`} className="m-auto w-full max-w-3xl">
            <SoldCelebrationGraphic
              playerName={lastResult.player?.full_name || "Player"}
              playerPhoto={lastResult.player?.photo_url}
              playerRole={lastResult.player?.primary_role}
              teamName={lastResult.winning_team?.name}
              teamShort={lastResult.winning_team?.short_name}
              teamLogo={lastResult.winning_team?.logo_url}
              teamColor={lastResult.winning_team?.primary_color}
              finalPrice={lastResult.final_price}
            />
          </div>
        )}

        {/* OVERLAY 4: UNSOLD ANIMATION */}
        {mode === "unsold" && lastResult?.status === "unsold" && (
          <div key={`unsold-${lastResult.id}`} className="m-auto w-full max-w-2xl">
            <UnsoldStampGraphic
              playerName={lastResult.player?.full_name || "Player"}
              playerPhoto={lastResult.player?.photo_url}
              basePrice={lastResult.base_price}
            />
          </div>
        )}

        {/* OVERLAY 5: TEAM DASHBOARD STRIP */}
        {mode === "team" && team && (
          <motion.div
            key={`team-${team.id}`}
            initial={{ x: -60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            className="max-w-3xl rounded-2xl border-2 border-purple-500/70 bg-[#040712]/95 p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <TeamCrest shortName={team.short_name} logoUrl={team.logo_url} primaryColor={team.primary_color} size="lg" />
                <div>
                  <div className="font-display text-3xl font-bold uppercase text-white">{team.name}</div>
                  <div className="text-xs uppercase tracking-wider text-cyan-400">{team.players_count} Players Acquired</div>
                </div>
              </div>
              <div className="flex gap-6 text-right font-mono">
                <div>
                  <div className="text-[11px] uppercase text-slate-400">Spent</div>
                  <div className="text-2xl font-bold text-amber-300">{formatINR(team.spent_purse, true)}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-slate-400">Remaining</div>
                  <div className="text-2xl font-bold text-emerald-400">{formatINR(team.remaining_purse, true)}</div>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* OVERLAY 6: AUCTION SUMMARY BUG */}
        {mode === "summary" && state && (
          <motion.div
            key="summary"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="rounded-2xl border-2 border-cyan-400/60 bg-[#040712]/95 px-8 py-4 shadow-2xl flex items-center justify-between text-white"
          >
            <div className="font-display text-2xl font-bold uppercase tracking-wider">
              {state.tournament_name} · Auction Summary
            </div>
            <div className="flex gap-8 font-mono text-lg">
              <div>SOLD: <strong className="text-amber-400">{state.stats.sold_count}</strong></div>
              <div>UNSOLD: <strong className="text-rose-400">{state.stats.unsold_count}</strong></div>
              <div>REMAINING: <strong className="text-cyan-300">{state.stats.remaining_count}</strong></div>
              <div>SPENT: <strong className="text-emerald-400">{formatINR(state.stats.total_spent, true)}</strong></div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
