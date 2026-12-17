import { motion } from "framer-motion";
import { Gavel, Sparkles, Trophy, XCircle } from "lucide-react";
import { formatINR } from "@/lib/utils";
import { PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";

export function StadiumLightSweep() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        animate={{ x: ["-30%", "120%"], opacity: [0.15, 0.35, 0.15] }}
        transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -top-24 h-[160%] w-64 -rotate-12 bg-gradient-to-r from-transparent via-cyan-400/15 to-transparent blur-2xl"
      />
      <motion.div
        animate={{ x: ["120%", "-30%"], opacity: [0.1, 0.28, 0.1] }}
        transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -top-24 h-[160%] w-72 rotate-12 bg-gradient-to-r from-transparent via-purple-500/15 to-transparent blur-2xl"
      />
    </div>
  );
}

export function BidPulseWave({ triggerKey }: { triggerKey: string | number }) {
  return (
    <motion.div
      key={triggerKey}
      initial={{ scale: 0.7, opacity: 0.8 }}
      animate={{ scale: 1.45, opacity: 0 }}
      transition={{ duration: 0.75, ease: "easeOut" }}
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
  compact?: boolean;
}) {
  return (
    <motion.div
      initial={{ scale: 0.8, opacity: 0, rotateX: 12 }}
      animate={{ scale: 1, opacity: 1, rotateX: 0 }}
      transition={{ type: "spring", stiffness: 220, damping: 18 }}
      className={`relative overflow-hidden rounded-3xl border-4 border-amber-400 bg-gradient-to-br from-amber-500/20 via-[#0F172A]/95 to-purple-950/90 text-center shadow-glow-gold ${
        compact ? "p-6" : "p-10 lg:p-12"
      }`}
    >
      {/* Animated gold light sweep */}
      <motion.div
        animate={{ x: ["-120%", "220%"] }}
        transition={{ duration: 2.4, repeat: Infinity, repeatDelay: 1.5 }}
        className="pointer-events-none absolute inset-y-0 w-40 skew-x-12 bg-gradient-to-r from-transparent via-amber-300/25 to-transparent"
      />

      {/* Confetti sparkles */}
      {[...Array(6)].map((_, idx) => (
        <motion.div
          key={idx}
          initial={{ y: 20, opacity: 0, scale: 0 }}
          animate={{ y: [-10, -45 - idx * 6], opacity: [0, 1, 0], scale: [0.5, 1.2, 0.6] }}
          transition={{ duration: 1.8, delay: idx * 0.12, repeat: Infinity, repeatDelay: 1.2 }}
          style={{ left: `${14 + idx * 14}%`, top: "28%" }}
          className="pointer-events-none absolute text-amber-300"
        >
          <Sparkles className="h-5 w-5" />
        </motion.div>
      ))}

      <motion.div
        initial={{ y: -26, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.08 }}
        className="relative flex items-center justify-center gap-3 font-display text-5xl lg:text-6xl font-bold uppercase tracking-[0.22em] text-amber-400"
      >
        <motion.span
          animate={{ rotate: [0, -25, 0] }}
          transition={{ duration: 0.5, delay: 0.15 }}
        >
          <Gavel className="h-12 w-12" />
        </motion.span>
        SOLD!
        <Trophy className="h-12 w-12" />
      </motion.div>

      <div className="relative mt-6 flex flex-wrap items-center justify-center gap-6">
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
          transition={{ delay: 0.2 }}
          className="relative mt-6 inline-flex items-center gap-4 rounded-2xl border border-amber-400/50 bg-slate-950/90 px-8 py-4"
        >
          <TeamCrest
            shortName={teamShort || "TM"}
            logoUrl={teamLogo}
            primaryColor={teamColor || "#F59E0B"}
            size="md"
          />
          <div className="text-left">
            <div className="text-xs uppercase tracking-wider text-slate-300">Acquired By {teamName}</div>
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
      initial={{ scale: 1.12, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.35 }}
      className={`relative overflow-hidden rounded-3xl border-4 border-rose-500/80 bg-gradient-to-br from-rose-950/80 via-[#0F172A]/95 to-slate-950 text-center shadow-2xl ${
        compact ? "p-6" : "p-10 lg:p-12"
      }`}
    >
      <motion.div
        initial={{ scale: 1.8, rotate: -12, opacity: 0 }}
        animate={{ scale: 1, rotate: -3, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
        className="inline-flex items-center gap-3 rounded-2xl border-4 border-rose-500 px-6 py-2 font-display text-5xl font-bold uppercase tracking-[0.2em] text-rose-400"
      >
        <XCircle className="h-12 w-12" /> UNSOLD
      </motion.div>
      <div className="mt-5 flex items-center justify-center gap-4">
        <PlayerAvatar name={playerName} photoUrl={playerPhoto} size="md" />
        <div className="text-left">
          <div className="font-display text-3xl font-bold text-white">{playerName}</div>
          <div className="font-mono text-sm text-slate-300">Base Price: {formatINR(basePrice)}</div>
        </div>
      </div>
    </motion.div>
  );
}
