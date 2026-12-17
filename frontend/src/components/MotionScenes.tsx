import { motion } from "framer-motion";
import { Flame, Gavel, Sparkles, Trophy, XCircle } from "lucide-react";
import { formatINR } from "@/lib/utils";
import { PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";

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
