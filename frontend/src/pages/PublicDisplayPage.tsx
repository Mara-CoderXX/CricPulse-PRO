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
  AuctionSummaryBoard,
  BidPulseWave,
  PlayerIntroWalkOn,
  SoldCelebrationGraphic,
  TeamPurseSpotlight,
  UnsoldStampGraphic,
} from "@/components/MotionScenes";

export function PublicDisplayPage() {
  const { tournamentId } = useParams();
  const tId = Number(tournamentId || 1);
  const { state, connected, connect } = useAuctionStore();

  useEffect(() => {
    connect(tId, "public");
  }, [tId, connect]);

  const player = state?.current_player;
  const result = state?.last_result;
  const scene = state?.active_overlay || "live";
  const spotlightTeam =
    state?.teams.find((t) => t.id === (state?.overlay_team_id || state?.teams?.[0]?.id)) || state?.teams?.[0];

  return (
    <div className="stadium-bg relative min-h-screen w-full overflow-x-clip flex flex-col justify-between p-4 sm:p-6 gap-4 select-none">
      <StadiumAtmosphere />

      {/* Clean Uncluttered Top Header */}
      <header className="relative flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm">
            <Trophy className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-theme-primary leading-none truncate">
              {state?.tournament_name || "CricPulse Live Auction"}
            </h1>
            <div className="mt-1 text-xs font-medium text-sky-600 dark:text-sky-400">
              Official Stadium Auction Display
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="text-right text-xs">
            <div className="text-theme-muted">Progress</div>
            <div className="font-mono text-sm font-bold text-theme-primary">
              <span className="text-amber-500">{state?.stats.sold_count ?? 0} Sold</span> ·{" "}
              <span className="text-rose-500">{state?.stats.unsold_count ?? 0} Unsold</span> ·{" "}
              <span className="text-sky-500">{state?.stats.remaining_count ?? 0} Left</span>
            </div>
          </div>
          <StatusPill status={connected ? state?.status || "idle" : "reconnecting"} />
        </div>
      </header>

      {/* Main Centered Stage (strictly single active scene — never collides with bottom bar) */}
      <main className="relative flex-1 flex items-center justify-center py-2">
        <AnimatePresence mode="wait">
          {scene === "team" && spotlightTeam ? (
            <TeamPurseSpotlight
              key={`team-${spotlightTeam.id}`}
              team={spotlightTeam}
              maxSquad={state?.settings.max_squad_size ?? 18}
            />
          ) : scene === "summary" && state ? (
            <AuctionSummaryBoard
              key="summary"
              tournamentName={state.tournament_name}
              teams={state.teams}
              stats={state.stats}
            />
          ) : scene === "sold" && result?.status === "sold" ? (
            <div key={`res-sold-${result.id}`} className="mx-auto w-full max-w-4xl">
              <SoldCelebrationGraphic
                playerName={result.player?.full_name || "Player"}
                playerPhoto={result.player?.photo_url}
                playerRole={result.player?.primary_role}
                teamName={result.winning_team?.name}
                teamShort={result.winning_team?.short_name}
                teamLogo={result.winning_team?.logo_url}
                teamColor={result.winning_team?.primary_color}
                finalPrice={result.final_price}
                basePrice={result.base_price}
              />
            </div>
          ) : scene === "unsold" && result?.status === "unsold" ? (
            <div key={`res-unsold-${result.id}`} className="mx-auto w-full max-w-3xl">
              <UnsoldStampGraphic
                playerName={result.player?.full_name || "Player"}
                playerPhoto={result.player?.photo_url}
                basePrice={result.base_price}
              />
            </div>
          ) : player && scene === "intro" ? (
            <PlayerIntroWalkOn key={`intro-${player.id}`} player={player} />
          ) : player ? (
            <motion.div
              key={`live-${player.id}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.3 }}
              className="grid w-full max-w-6xl gap-5 lg:grid-cols-12 items-stretch"
            >
              {/* Uncluttered Player Profile Card */}
              <div className="broadcast-card-glow lg:col-span-7 rounded-2xl p-5 sm:p-7 flex flex-col sm:flex-row gap-5 items-center">
                <PlayerAvatar
                  name={player.full_name}
                  photoUrl={player.photo_url}
                  role={player.primary_role}
                  size="xl"
                  className="h-28 w-28 sm:h-36 sm:w-36 shrink-0"
                />
                <div className="flex-1 space-y-3 text-center sm:text-left min-w-0 w-full">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <span className="rounded-md bg-sky-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-sky-600 dark:text-sky-400">
                      {player.player_code}
                    </span>
                    <span className="rounded-md bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                      {player.classification} · {player.primary_role}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-4xl font-bold text-theme-primary leading-tight truncate">
                    {player.full_name}
                  </h2>
                  <p className="text-sm text-theme-secondary">
                    {player.batting_style} · {player.bowling_style}{player.city ? ` · ${player.city}` : ""}
                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    {[
                      ["Matches", player.stats_json?.matches ?? 0],
                      ["Runs", player.stats_json?.runs ?? 0],
                      ["Wickets", player.stats_json?.wickets ?? 0],
                      ["Strike Rate", player.stats_json?.strike_rate ?? 0],
                    ].map(([lbl, v]) => (
                      <div key={String(lbl)} className="surface-inset rounded-xl p-2.5 text-center">
                        <div className="text-xs text-theme-muted">{lbl}</div>
                        <div className="font-mono text-xl font-bold text-theme-primary">{v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Uncluttered Bid & Countdown Panel */}
              <div className="broadcast-card-glow lg:col-span-5 rounded-2xl p-5 sm:p-7 flex flex-col items-center justify-center gap-4 text-center">
                <CountdownRing
                  remaining={state?.countdown_remaining ?? 0}
                  total={state?.countdown_total ?? 30}
                  size={112}
                />

                <div className="relative w-full rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                  <BidPulseWave triggerKey={state?.current_bid ?? 0} />
                  <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    {state?.current_bid ? "Current Highest Bid" : "Opening Base Price"}
                  </div>
                  <motion.div
                    key={state?.current_bid ?? player.base_price}
                    initial={{ scale: 0.9 }}
                    animate={{ scale: 1 }}
                    className="mt-1 font-mono text-3xl sm:text-4xl font-bold text-theme-primary"
                  >
                    {formatINR(state?.current_bid ?? player.base_price)}
                  </motion.div>
                </div>

                {state?.current_bidder_team ? (
                  <motion.div
                    key={state.current_bidder_team.id}
                    initial={{ y: 8, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    className="surface-inset flex w-full items-center justify-center gap-3 rounded-xl px-4 py-3"
                  >
                    <TeamCrest
                      shortName={state.current_bidder_team.short_name}
                      logoUrl={state.current_bidder_team.logo_url}
                      primaryColor={state.current_bidder_team.primary_color}
                      size="sm"
                    />
                    <div className="text-left min-w-0">
                      <div className="text-xs text-theme-muted">Leading Franchise</div>
                      <div className="font-display text-xl font-bold text-amber-600 dark:text-amber-300 truncate">
                        {state.current_bidder_team.name}
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <div className="text-xs text-theme-muted">Paddles Open — Awaiting Opening Bid</div>
                )}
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
                  basePrice={result.base_price}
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
              className="mx-auto max-w-xl text-center space-y-3 py-8"
            >
              <Gavel className="mx-auto h-14 w-14 text-sky-500" />
              <h2 className="font-display text-3xl font-bold text-theme-primary">
                Next Player Coming Up Shortly
              </h2>
              <p className="text-sm text-theme-muted">Stay tuned for the upcoming auction lot.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Clean Non-Colliding Bottom Purse Strip */}
      <footer className="relative grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2 border-t border-[var(--border-color)] pt-3">
        {(state?.teams || []).map((t) => (
          <div key={t.id} className="broadcast-card flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="sm" />
              <div className="truncate font-display text-base font-bold text-theme-primary">{t.short_name}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono text-xs sm:text-sm font-bold text-sky-600 dark:text-sky-400">
                {formatINR(t.remaining_purse, true)}
              </div>
              <div className="text-xs text-theme-muted">{t.players_count} Players</div>
            </div>
          </div>
        ))}
      </footer>
    </div>
  );
}
