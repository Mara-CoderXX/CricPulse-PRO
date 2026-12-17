import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Trophy, XCircle } from "lucide-react";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";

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
      {mode === "intro" && player && (
        <motion.div
          initial={{ x: -80, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          className="max-w-4xl rounded-2xl border-2 border-cyan-400/70 bg-gradient-to-r from-[#040712]/95 via-[#0F172A]/95 to-[#1E1B4B]/95 p-6 shadow-2xl"
        >
          <div className="flex items-center gap-6">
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
          initial={{ y: 60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="flex items-center justify-between gap-6 rounded-2xl border-2 border-cyan-400/70 bg-gradient-to-r from-[#040712]/95 via-[#0B132B]/95 to-[#040712]/95 px-7 py-4 shadow-2xl"
        >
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
              <div className="font-mono text-4xl font-bold text-white">
                {formatINR(state?.current_bid ?? player.base_price)}
              </div>
            </div>

            {state?.current_bidder_team && (
              <div className="flex items-center gap-3 rounded-xl border border-amber-400/40 bg-amber-400/15 px-4 py-2">
                <TeamCrest
                  shortName={state.current_bidder_team.short_name}
                  logoUrl={state.current_bidder_team.logo_url}
                  primaryColor={state.current_bidder_team.primary_color}
                  size="sm"
                />
                <div className="font-display text-2xl font-bold text-amber-300">
                  {state.current_bidder_team.name}
                </div>
              </div>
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
      {mode === "sold" && (
        <AnimatePresence>
          {lastResult?.status === "sold" && (
            <motion.div
              initial={{ scale: 0.75, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="m-auto w-full max-w-3xl rounded-3xl border-4 border-amber-400 bg-gradient-to-br from-[#0A1128]/95 via-[#1E1B4B]/95 to-[#040712]/95 p-10 text-center shadow-glow-gold"
            >
              <div className="flex items-center justify-center gap-3 font-display text-6xl font-bold uppercase tracking-[0.2em] text-amber-400">
                <Trophy className="h-14 w-14" /> SOLD!
              </div>
              <div className="mt-6 flex items-center justify-center gap-6">
                <PlayerAvatar
                  name={lastResult.player?.full_name || "Player"}
                  photoUrl={lastResult.player?.photo_url}
                  size="lg"
                />
                <div className="text-left">
                  <div className="font-display text-4xl font-bold text-white">{lastResult.player?.full_name}</div>
                  <div className="text-sm uppercase tracking-wider text-cyan-300">{lastResult.player?.primary_role}</div>
                </div>
              </div>
              {lastResult.winning_team && (
                <div className="mt-6 inline-flex items-center gap-4 rounded-2xl border border-amber-400/50 bg-slate-950/90 px-8 py-4">
                  <TeamCrest
                    shortName={lastResult.winning_team.short_name}
                    logoUrl={lastResult.winning_team.logo_url}
                    primaryColor={lastResult.winning_team.primary_color}
                    size="md"
                  />
                  <div className="text-left">
                    <div className="text-xs uppercase text-slate-400">{lastResult.winning_team.name}</div>
                    <div className="font-mono text-3xl font-bold text-amber-300">
                      {formatINR(lastResult.final_price)}
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* OVERLAY 4: UNSOLD ANIMATION */}
      {mode === "unsold" && lastResult?.status === "unsold" && (
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="m-auto w-full max-w-2xl rounded-3xl border-4 border-rose-500 bg-[#0A1128]/95 p-10 text-center shadow-2xl"
        >
          <div className="flex items-center justify-center gap-3 font-display text-6xl font-bold uppercase tracking-[0.2em] text-rose-400">
            <XCircle className="h-14 w-14" /> UNSOLD
          </div>
          <div className="mt-4 font-display text-4xl font-bold text-white">{lastResult.player?.full_name}</div>
          <div className="mt-2 font-mono text-lg text-slate-300">Base Price: {formatINR(lastResult.base_price)}</div>
        </motion.div>
      )}

      {/* OVERLAY 5: TEAM DASHBOARD STRIP */}
      {mode === "team" && team && (
        <div className="max-w-3xl rounded-2xl border-2 border-purple-500/70 bg-[#040712]/95 p-6 shadow-2xl">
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
        </div>
      )}

      {/* OVERLAY 6: AUCTION SUMMARY BUG */}
      {mode === "summary" && state && (
        <div className="rounded-2xl border-2 border-cyan-400/60 bg-[#040712]/95 px-8 py-4 shadow-2xl flex items-center justify-between">
          <div className="font-display text-2xl font-bold uppercase tracking-wider text-white">
            {state.tournament_name} · Auction Summary
          </div>
          <div className="flex gap-8 font-mono text-lg">
            <div>SOLD: <strong className="text-amber-400">{state.stats.sold_count}</strong></div>
            <div>UNSOLD: <strong className="text-rose-400">{state.stats.unsold_count}</strong></div>
            <div>REMAINING: <strong className="text-cyan-300">{state.stats.remaining_count}</strong></div>
            <div>SPENT: <strong className="text-emerald-400">{formatINR(state.stats.total_spent, true)}</strong></div>
          </div>
        </div>
      )}
    </div>
  );
}
