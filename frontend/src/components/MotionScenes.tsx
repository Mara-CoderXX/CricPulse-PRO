import { motion } from "framer-motion";
import { Flame, Gavel, Shield, Sparkles, Trophy, XCircle } from "lucide-react";
import { formatINR } from "@/lib/utils";
import { PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import type { AuctionState, Player } from "@/types";

export function StadiumLightSweep() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        animate={{ x: ["-30%", "130%"], opacity: [0.12, 0.35, 0.12] }}
        transition={{ duration: 6.5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -top-24 h-[170%] w-64 -rotate-12 bg-gradient-to-r from-transparent via-sky-400/20 to-transparent blur-2xl"
      />
      <motion.div
        animate={{ x: ["130%", "-30%"], opacity: [0.1, 0.28, 0.1] }}
        transition={{ duration: 8.5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -top-24 h-[170%] w-72 rotate-12 bg-gradient-to-r from-transparent via-purple-500/20 to-transparent blur-2xl"
      />
    </div>
  );
}

export function BidPulseWave({ triggerKey }: { triggerKey: string | number }) {
  return (
    <motion.div
      key={triggerKey}
      initial={{ scale: 0.78, opacity: 0.85 }}
      animate={{ scale: 1.25, opacity: 0 }}
      transition={{ duration: 0.65, ease: "easeOut" }}
      className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-amber-400"
    />
  );
}

export function SoldCelebrationGraphic({
  playerName,
  playerPhoto,
  playerRole,
  teamName,
  teamShort,
  teamLogo,
  teamColor,
  finalPrice,
  basePrice,
  compact = false,
}: {
  playerName: string;
  playerPhoto?: string | null;
  playerRole?: string;
  teamName?: string;
  teamShort?: string;
  teamLogo?: string | null;
  teamColor?: string;
  finalPrice: number;
  basePrice?: number;
  compact?: boolean;
}) {
  const ratio = basePrice && basePrice > 0 ? finalPrice / basePrice : 1;
  const tag =
    ratio >= 3
      ? "BLOCKBUSTER SIGNING"
      : ratio >= 2
      ? "INTENSE BIDDING WAR"
      : "OFFICIAL HAMMER DROP";

  return (
    <motion.div
      initial={{ scale: 0.84, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 230, damping: 18 }}
      style={{
        boxShadow: `0 0 50px ${teamColor || "#F59E0B"}55`,
      }}
      className={`relative overflow-hidden rounded-3xl border-4 border-amber-400 bg-gradient-to-br from-[#060C1E] via-[#17113B] to-[#040712] text-center ${
        compact ? "p-6" : "p-10 lg:p-12"
      }`}
    >
      {/* Diagonal IPL broadcast accent slash */}
      <div
        style={{ backgroundColor: teamColor || "#F59E0B" }}
        className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 rotate-45 opacity-25 blur-xl"
      />

      {/* Shimmering gold light sweep */}
      <motion.div
        animate={{ x: ["-130%", "240%"] }}
        transition={{ duration: 2.2, repeat: Infinity, repeatDelay: 1.4 }}
        className="pointer-events-none absolute inset-y-0 w-44 skew-x-12 bg-gradient-to-r from-transparent via-amber-300/30 to-transparent"
      />

      {/* Flying golden stadium sparks */}
      {[...Array(7)].map((_, idx) => (
        <motion.div
          key={idx}
          initial={{ y: 24, opacity: 0, scale: 0 }}
          animate={{ y: [-8, -56 - idx * 5], opacity: [0, 1, 0], scale: [0.4, 1.25, 0.5] }}
          transition={{ duration: 1.7, delay: idx * 0.1, repeat: Infinity, repeatDelay: 1.1 }}
          style={{ left: `${10 + idx * 13}%`, top: "30%" }}
          className="pointer-events-none absolute text-amber-300"
        >
          <Sparkles className="h-5 w-5" />
        </motion.div>
      ))}

      <motion.div
        initial={{ y: -14, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="relative inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.22em] text-amber-300"
      >
        <Flame className="h-3.5 w-3.5 text-amber-400" /> {tag}
      </motion.div>

      <motion.div
        initial={{ y: -22, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.08 }}
        className="relative mt-3 flex items-center justify-center gap-3 font-display text-5xl lg:text-6xl font-bold uppercase tracking-[0.22em] text-amber-400"
      >
        <motion.span
          animate={{ rotate: [0, -35, 6, 0] }}
          transition={{ duration: 0.55, delay: 0.12 }}
        >
          <Gavel className="h-12 w-12" />
        </motion.span>
        SOLD!
        <Trophy className="h-12 w-12" />
      </motion.div>

      <div className="relative mt-5 flex flex-wrap items-center justify-center gap-6">
        <PlayerAvatar name={playerName} photoUrl={playerPhoto} size={compact ? "md" : "lg"} />
        <div className="text-left">
          <div className="font-display text-3xl lg:text-4xl font-bold text-white">{playerName}</div>
          {playerRole && <div className="text-sm uppercase tracking-wider text-cyan-300">{playerRole}</div>}
        </div>
      </div>

      {teamName && (
        <motion.div
          initial={{ y: 18, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.18 }}
          style={{ borderColor: `${teamColor || "#F59E0B"}99` }}
          className="relative mt-6 inline-flex items-center gap-4 rounded-2xl border-2 bg-slate-950/90 px-8 py-4 shadow-xl"
        >
          <TeamCrest
            shortName={teamShort || "TM"}
            logoUrl={teamLogo}
            primaryColor={teamColor || "#F59E0B"}
            size="md"
          />
          <div className="text-left">
            <div className="text-xs uppercase tracking-wider text-slate-300">Sold To {teamName}</div>
            <div className="font-mono text-3xl font-bold text-amber-300">{formatINR(finalPrice)}</div>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

export function UnsoldStampGraphic({
  playerName,
  playerPhoto,
  basePrice,
  compact = false,
}: {
  playerName: string;
  playerPhoto?: string | null;
  basePrice: number;
  compact?: boolean;
}) {
  return (
    <motion.div
      initial={{ scale: 1.08, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.35 }}
      className={`relative overflow-hidden rounded-3xl border-4 border-rose-500/80 bg-gradient-to-br from-rose-950/85 via-[#0F172A]/95 to-slate-950 text-center shadow-2xl ${
        compact ? "p-6" : "p-10 lg:p-12"
      }`}
    >
      <motion.div
        initial={{ scale: 1.9, rotate: -14, opacity: 0 }}
        animate={{ scale: 1, rotate: -3, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
        className="inline-flex items-center gap-3 rounded-2xl border-4 border-rose-500 px-6 py-2 font-display text-5xl font-bold uppercase tracking-[0.2em] text-rose-400"
      >
        <XCircle className="h-12 w-12" /> UNSOLD · PASSED
      </motion.div>
      <div className="mt-5 flex items-center justify-center gap-4">
        <PlayerAvatar name={playerName} photoUrl={playerPhoto} size="md" />
        <div className="text-left">
          <div className="font-display text-3xl font-bold text-white">{playerName}</div>
          <div className="font-mono text-sm text-slate-300">Reserve Price: {formatINR(basePrice)}</div>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Broadcast Walk-On Spotlight when a new player enters the auction floor.
 * Plays gracefully before bidding countdown opens.
 */
export function PlayerIntroWalkOn({ player }: { player: Player }) {
  return (
    <motion.div
      key={`walkon-${player.id}`}
      initial={{ opacity: 0, y: 24, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -20, scale: 0.97 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="relative overflow-hidden mx-auto w-full max-w-4xl rounded-2xl border border-sky-500/40 bg-[var(--bg-surface)] p-6 sm:p-8 shadow-xl"
    >
      {/* Clean Subtle Light Sweep across Walk-On Header */}
      <motion.div
        animate={{ x: ["-120%", "220%"] }}
        transition={{ duration: 2.6, repeat: Infinity, repeatDelay: 1.5 }}
        className="pointer-events-none absolute inset-y-0 w-36 skew-x-12 bg-gradient-to-r from-transparent via-sky-400/15 to-transparent"
      />

      <div className="relative space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
          <motion.span
            initial={{ x: -16, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="inline-flex items-center gap-2 rounded-full bg-sky-500/15 border border-sky-500/35 px-3 py-1 text-xs font-semibold text-sky-600 dark:text-sky-300"
          >
            <Sparkles className="h-3.5 w-3.5" /> Next Player Spotlight · Floor Intro
          </motion.span>
          <span className="font-mono text-xs font-semibold text-theme-muted">
            {player.player_code} · {player.classification}
          </span>
        </div>

        <div className="flex flex-col md:flex-row items-center gap-6">
          <motion.div
            initial={{ scale: 0.86, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.12, type: "spring", stiffness: 210, damping: 20 }}
            className="shrink-0"
          >
            <PlayerAvatar
              name={player.full_name}
              photoUrl={player.photo_url}
              role={player.primary_role}
              size="xl"
              className="h-28 w-28 sm:h-36 sm:w-36"
            />
          </motion.div>

          <div className="flex-1 text-center md:text-left space-y-2.5 min-w-0 w-full">
            <motion.div
              initial={{ x: 20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ delay: 0.18 }}
            >
              <span className="inline-block rounded-md bg-amber-500/15 border border-amber-500/35 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                {player.primary_role}{player.category_name ? ` · ${player.category_name}` : ""}
              </span>
              <h2 className="mt-1.5 font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-theme-primary leading-tight">
                {player.full_name}
              </h2>
              <p className="text-sm text-theme-secondary mt-0.5">
                {player.batting_style} · {player.bowling_style}{player.city ? ` · ${player.city}` : ""}
              </p>
            </motion.div>

            <motion.div
              initial={{ y: 12, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.28 }}
              className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2"
            >
              {[
                ["Matches", player.stats_json?.matches ?? 0],
                ["Runs", player.stats_json?.runs ?? 0],
                ["Wickets", player.stats_json?.wickets ?? 0],
                ["SR", player.stats_json?.strike_rate ?? 0],
              ].map(([lbl, val]) => (
                <div key={String(lbl)} className="surface-inset rounded-xl px-2 py-2.5 text-center">
                  <div className="text-xs text-theme-muted">{lbl}</div>
                  <div className="font-mono text-lg sm:text-xl font-bold text-theme-primary">{val}</div>
                </div>
              ))}
            </motion.div>
          </div>

          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.34 }}
            className="w-full md:w-48 shrink-0 rounded-2xl border border-amber-500/40 bg-amber-500/12 p-4 text-center"
          >
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">Base Reserve Price</div>
            <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold text-theme-primary">
              {formatINR(player.base_price)}
            </div>
          </motion.div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-theme-muted">
            <span>Presenting Player Profile...</span>
            <span>Bidding Timer Opens Automatically</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-500/20">
            <motion.div
              key={`bar-${player.id}`}
              initial={{ width: "0%" }}
              animate={{ width: "100%" }}
              transition={{ duration: 4.5, ease: "linear" }}
              className="h-full rounded-full bg-sky-500"
            />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function TeamPurseSpotlight({ team, maxSquad }: { team: AuctionState["teams"][number]; maxSquad: number }) {
  const pct = team.initial_purse > 0 ? Math.max(0, Math.min(100, (team.remaining_purse / team.initial_purse) * 100)) : 0;
  return (
    <motion.div
      key={`team-spot-${team.id}`}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      className="mx-auto w-full max-w-3xl rounded-2xl border border-sky-500/35 bg-[var(--bg-surface)] p-6 sm:p-8 shadow-xl space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-color)] pb-4">
        <div className="flex items-center gap-4">
          <TeamCrest shortName={team.short_name} logoUrl={team.logo_url} primaryColor={team.primary_color} size="lg" />
          <div>
            <div className="text-xs font-semibold text-sky-600 dark:text-sky-400">Franchise Purse Spotlight</div>
            <h2 className="font-display text-3xl font-bold text-theme-primary">{team.name}</h2>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-theme-muted">Squad Slots</div>
          <div className="font-mono text-2xl font-bold text-theme-primary">
            {team.players_count} / {maxSquad}
          </div>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="surface-inset rounded-xl p-4">
          <div className="text-xs text-theme-muted">Remaining Purse</div>
          <div className="mt-1 font-mono text-3xl font-bold text-emerald-600 dark:text-emerald-400">
            {formatINR(team.remaining_purse)}
          </div>
        </div>
        <div className="surface-inset rounded-xl p-4">
          <div className="text-xs text-theme-muted">Amount Spent</div>
          <div className="mt-1 font-mono text-3xl font-bold text-amber-600 dark:text-amber-400">
            {formatINR(team.spent_purse)}
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-xs text-theme-muted">
          <span>Purse Capacity Remaining</span>
          <span className="font-mono font-semibold">{pct.toFixed(0)}%</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-500/20">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.6 }}
            className="h-full rounded-full"
            style={{ backgroundColor: team.primary_color }}
          />
        </div>
      </div>
    </motion.div>
  );
}

export function AuctionSummaryBoard({
  tournamentName,
  teams,
  stats,
}: {
  tournamentName: string;
  teams: AuctionState["teams"];
  stats: { sold_count: number; unsold_count: number; remaining_count: number; total_spent: number };
}) {
  return (
    <motion.div
      key="auction-summary-board"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      className="mx-auto w-full max-w-5xl rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 shadow-xl space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-4">
        <div className="flex items-center gap-2.5">
          <Shield className="h-6 w-6 text-sky-500" />
          <h2 className="font-display text-2xl font-bold text-theme-primary">{tournamentName} · Auction Summary</h2>
        </div>
        <div className="flex flex-wrap gap-4 font-mono text-sm">
          <span>Sold: <strong className="text-amber-500">{stats.sold_count}</strong></span>
          <span>Unsold: <strong className="text-rose-500">{stats.unsold_count}</strong></span>
          <span>Left: <strong className="text-sky-500">{stats.remaining_count}</strong></span>
          <span>Total Spend: <strong className="text-emerald-500">{formatINR(stats.total_spent, true)}</strong></span>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {teams.map((t) => (
          <div key={t.id} className="surface-inset rounded-xl p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamCrest shortName={t.short_name} logoUrl={t.logo_url} primaryColor={t.primary_color} size="sm" />
              <div className="min-w-0">
                <div className="font-semibold text-sm text-theme-primary truncate">{t.name}</div>
                <div className="text-xs text-theme-muted">{t.players_count} Players</div>
              </div>
            </div>
            <div className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
              {formatINR(t.remaining_purse, true)}
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
}
