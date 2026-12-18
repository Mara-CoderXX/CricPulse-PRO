import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { formatINR, getWsUrl } from "@/lib/utils";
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
    connect(tId, "public");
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
    <div className="overlay-transparent fixed inset-0 overflow-hidden p-8 sm:p-10 flex flex-col justify-end pointer-events-none select-none">
      <AnimatePresence mode="wait">
        {mode === "intro" && player && (
          <motion.div
            key={`intro-${player.id}`}
            initial={{ x: -120, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -80, opacity: 0 }}
            transition={{ type: "spring", stiffness: 180, damping: 20 }}
            className="relative overflow-hidden max-w-4xl rounded-2xl border-2 border-cyan-400/75 bg-[#090f1d]/95 p-6 shadow-2xl"
          >
            <div className="relative flex items-center gap-6">
              <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} role={player.primary_role} size="xl" className="h-32 w-32" />
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-3">
                  <span className="rounded bg-cyan-400 px-2.5 py-0.5 font-mono text-xs font-bold text-slate-950">
                    {player.player_code}
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                    {player.primary_role} · {player.classification}
                  </span>
                </div>
                <h1 className="font-display text-4xl sm:text-5xl font-bold uppercase tracking-wide text-white">
                  {player.full_name}
                </h1>
                <div className="flex flex-wrap gap-6 pt-1 font-mono text-sm text-slate-200">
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

        {mode === "live" && player && (
          <motion.div
            key={`live-${player.id}`}
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="relative flex flex-wrap items-center justify-between gap-6 rounded-2xl border-2 border-cyan-400/75 bg-[#090f1d]/95 px-7 py-4 shadow-2xl"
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
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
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

        {mode === "unsold" && lastResult?.status === "unsold" && (
          <div key={`unsold-${lastResult.id}`} className="m-auto w-full max-w-2xl">
            <UnsoldStampGraphic
              playerName={lastResult.player?.full_name || "Player"}
              playerPhoto={lastResult.player?.photo_url}
              basePrice={lastResult.base_price}
            />
          </div>
        )}

        {mode === "team" && team && (
          <motion.div
            key={`team-${team.id}`}
            initial={{ x: -60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            className="max-w-3xl rounded-2xl border-2 border-indigo-400/70 bg-[#090f1d]/95 p-6 shadow-2xl"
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
                  <div className="text-xs uppercase text-slate-400">Spent</div>
                  <div className="text-2xl font-bold text-amber-300">{formatINR(team.spent_purse, true)}</div>
                </div>
                <div>
                  <div className="text-xs uppercase text-slate-400">Remaining Purse</div>
                  <div className="text-2xl font-bold text-emerald-400">{formatINR(team.remaining_purse, true)}</div>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {mode === "summary" && state && (
          <motion.div
            key="summary"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="rounded-xl border border-slate-700 bg-[#090f1d]/95 px-6 py-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-6 text-white">
              <div className="font-display text-lg font-bold tracking-wider text-cyan-400">
                {state.tournament_name} · STANDINGS
              </div>
              <div className="flex flex-wrap gap-6 font-mono text-xs">
                {state.teams.slice(0, 6).map((t) => (
                  <span key={t.id}>
                    <strong className="text-amber-300">{t.short_name}</strong>: {formatINR(t.remaining_purse, true)} ({t.players_count})
                  </span>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Dedicated Cricket Match OBS Browser Source Overlay
 * Follows TV cricket broadcast timing: compact pitch-safe score bug during live deliveries,
 * temporary 3.2s stingers on 4/6/Wicket, Between-Overs summary only between overs,
 * and full Scorecard during innings break / post-match. Never displays auction data.
 */
export function MatchObsOverlayPage({
  forcedScene,
}: {
  forcedScene?: "auto" | "score_bug" | "between_overs" | "scorecard";
}) {
  const { matchId = "1" } = useParams();
  const mId = Number(matchId);

  const { data: initialMatch, refetch } = useQuery({
    queryKey: ["obs-match", mId],
    queryFn: () => apiFetch<any>(`/matches/${mId}`),
    refetchInterval: 8000,
  });

  const [wsMatch, setWsMatch] = useState<any | null>(null);
  const [stinger, setStinger] = useState<{ title: string; detail: string; tone: "four" | "six" | "wicket" } | null>(null);
  const lastBallIdRef = useRef<number | null>(null);

  useEffect(() => {
    document.body.classList.add("obs-mode");
    document.documentElement.style.background = "transparent";
    const ws = new WebSocket(getWsUrl(`/ws/public/match/${mId}`));
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.event === "match.sync" || msg.event === "match.updated") {
          setWsMatch(msg.data);
        }
      } catch {
        // ignore
      }
    };
    const timer = window.setInterval(() => refetch(), 12000);
    return () => {
      window.clearInterval(timer);
      ws.close();
      document.body.classList.remove("obs-mode");
      document.documentElement.style.background = "";
    };
  }, [mId, refetch]);

  const match = wsMatch || initialMatch;
  const inn = (match?.innings || []).find((i: any) => !i.is_completed) || (match?.innings || [])[(match?.innings?.length || 1) - 1];
  const latestBall = inn?.last_ball;

  useEffect(() => {
    if (!latestBall?.id || latestBall.id === lastBallIdRef.current) return;
    if (lastBallIdRef.current !== null) {
      if (latestBall.is_wicket) {
        setStinger({
          title: "WICKET!",
          detail: latestBall.commentary_text || "Dismissal recorded",
          tone: "wicket",
        });
      } else if (latestBall.runs_off_bat === 6) {
        setStinger({
          title: "MAXIMUM SIX!",
          detail: latestBall.commentary_text || "Cleared the boundary rope",
          tone: "six",
        });
      } else if (latestBall.runs_off_bat === 4) {
        setStinger({
          title: "BOUNDARY FOUR!",
          detail: latestBall.commentary_text || "Raced to the fence",
          tone: "four",
        });
      }
    }
    lastBallIdRef.current = latestBall.id;
  }, [latestBall]);

  useEffect(() => {
    if (!stinger) return;
    const t = window.setTimeout(() => setStinger(null), 3200);
    return () => window.clearTimeout(t);
  }, [stinger]);

  if (!match) return null;

  const activeScene =
    forcedScene && forcedScene !== "auto"
      ? forcedScene
      : match.active_overlay || (match.status === "innings_break" ? "scorecard" : inn?.is_over_break ? "between_overs" : "score_bug");

  if (activeScene === "clean_feed") {
    return <div className="overlay-transparent fixed inset-0 pointer-events-none" />;
  }

  return (
    <div className="overlay-transparent fixed inset-0 overflow-hidden p-6 sm:p-8 flex flex-col justify-end pointer-events-none select-none text-white">
      <AnimatePresence mode="wait">
        {stinger && (
          <motion.div
            key={stinger.title}
            initial={{ y: -30, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className={`mb-4 mx-auto w-full max-w-2xl rounded-2xl border-2 px-8 py-5 text-center shadow-2xl ${
              stinger.tone === "wicket"
                ? "border-rose-400 bg-rose-700/95"
                : stinger.tone === "six"
                ? "border-amber-300 bg-indigo-900/95"
                : "border-emerald-300 bg-emerald-800/95"
            }`}
          >
            <div className="font-display text-4xl font-bold tracking-wide">{stinger.title}</div>
            <div className="mt-1 text-sm font-medium text-white/90">{stinger.detail}</div>
          </motion.div>
        )}

        {(activeScene === "between_overs" || activeScene === "scorecard") && inn ? (
          <motion.div
            key={activeScene}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            className="mx-auto w-full max-w-5xl rounded-2xl border border-emerald-400/50 bg-[#080d18]/95 p-6 shadow-2xl space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between border-b border-white/10 pb-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  {activeScene === "between_overs" ? "End of Over Summary" : `Innings ${inn.innings_number} Scorecard`}
                </div>
                <div className="font-display text-3xl font-bold">{match.match_title}</div>
              </div>
              <div className="text-right font-mono">
                <div className="text-3xl font-bold text-amber-400">
                  {inn.batting_team?.short_name} {inn.runs}/{inn.wickets} ({inn.overs} ov)
                </div>
                <div className="text-xs text-slate-300">
                  CRR {inn.crr}{inn.target_runs ? ` · Target ${inn.target_runs} · RRR ${inn.rrr}` : ""}
                </div>
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-4 text-sm">
              <div className="rounded-xl bg-white/5 p-3">
                <div className="text-xs text-slate-400">Striker</div>
                <div className="font-bold">{inn.striker?.full_name || "—"}</div>
                <div className="font-mono text-emerald-300">
                  {inn.striker ? `${inn.striker.batting.runs} (${inn.striker.batting.balls}b)` : ""}
                </div>
              </div>
              <div className="rounded-xl bg-white/5 p-3">
                <div className="text-xs text-slate-400">Non-Striker</div>
                <div className="font-bold">{inn.non_striker?.full_name || "—"}</div>
                <div className="font-mono text-slate-200">
                  {inn.non_striker ? `${inn.non_striker.batting.runs} (${inn.non_striker.batting.balls}b)` : ""}
                </div>
              </div>
              <div className="rounded-xl bg-white/5 p-3">
                <div className="text-xs text-slate-400">Bowler</div>
                <div className="font-bold">{inn.bowler?.full_name || "—"}</div>
                <div className="font-mono text-sky-300">
                  {inn.bowler ? `${inn.bowler.bowling.wickets}/${inn.bowler.bowling.runs} (${inn.bowler.bowling.overs})` : ""}
                </div>
              </div>
            </div>
          </motion.div>
        ) : (
          /* Compact Pitch-Safe Lower-Third Score Bug (leaves >85% camera field clean) */
          <motion.div
            key="score-bug"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="w-full rounded-xl border-t-4 border-emerald-400 bg-[#080d18]/95 px-6 py-3 shadow-2xl flex flex-wrap items-center justify-between gap-4"
          >
            <div className="flex items-center gap-4">
              <div className="rounded-lg bg-emerald-500 px-3 py-1 font-display text-xl font-bold text-slate-950">
                {inn?.batting_team?.short_name || match.team_a?.short_name} {inn ? `${inn.runs}/${inn.wickets}` : "0/0"}
              </div>
              <div className="font-mono text-xs sm:text-sm text-slate-200">
                <span className="text-amber-300 font-bold">({inn?.overs ?? "0.0"}/{match.overs_limit} ov)</span> · CRR {inn?.crr ?? 0}
                {inn?.target_runs ? ` · Target ${inn.target_runs} · RRR ${inn.rrr}` : ""}
              </div>
            </div>

            {inn && (
              <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm font-mono">
                {inn.striker && (
                  <span>
                    <strong className="text-white">{inn.striker.full_name}*</strong>{" "}
                    <span className="text-emerald-300">{inn.striker.batting.runs}({inn.striker.batting.balls})</span>
                  </span>
                )}
                {inn.bowler && (
                  <span className="text-sky-300">
                    {inn.bowler.full_name} {inn.bowler.bowling.wickets}-{inn.bowler.bowling.runs}
                  </span>
                )}
                <div className="flex items-center gap-1">
                  {(inn.this_over_balls || []).slice(-6).map((b: any) => (
                    <span
                      key={b.id}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                        b.is_wicket
                          ? "bg-rose-600 text-white"
                          : b.runs_off_bat === 4 || b.runs_off_bat === 6
                          ? "bg-amber-400 text-slate-950"
                          : "bg-slate-800 text-slate-100"
                      }`}
                    >
                      {b.is_wicket ? "W" : b.runs_off_bat + b.extra_runs}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
