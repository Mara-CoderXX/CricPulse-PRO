import { X, CheckCircle2, AlertTriangle, Info, Trophy } from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import { useToastStore } from "@/stores/useToastStore";

export function PlayerAvatar({
  name,
  photoUrl,
  role,
  size = "md",
  className,
}: {
  name: string;
  photoUrl?: string | null;
  role?: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const sizes = {
    sm: "h-10 w-10 text-xs",
    md: "h-14 w-14 text-base",
    lg: "h-24 w-24 text-2xl",
    xl: "h-44 w-44 text-4xl",
  };
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        className={cn(
          "rounded-2xl border-2 border-cyan-400/40 object-cover shadow-lg bg-slate-900",
          sizes[size],
          className
        )}
      />
    );
  }
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border-2 border-cyan-400/40 bg-gradient-to-br from-slate-800 via-indigo-950 to-slate-900 font-display font-bold text-cyan-300 shadow-lg",
        sizes[size],
        className
      )}
    >
      <span>{getInitials(name)}</span>
      {role && size === "xl" && (
        <span className="mt-1 text-[11px] font-sans font-semibold uppercase tracking-widest text-cyan-400/80">
          {role}
        </span>
      )}
    </div>
  );
}

export function TeamCrest({
  shortName,
  logoUrl,
  primaryColor = "#00D4FF",
  size = "md",
}: {
  shortName: string;
  logoUrl?: string | null;
  primaryColor?: string;
  size?: "sm" | "md" | "lg";
}) {
  const sizes = {
    sm: "h-8 w-8 text-xs",
    md: "h-11 w-11 text-sm",
    lg: "h-16 w-16 text-xl",
  };
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={shortName}
        className={cn("rounded-xl border border-white/15 object-cover bg-slate-900", sizes[size])}
      />
    );
  }
  return (
    <div
      style={{
        borderColor: `${primaryColor}88`,
        background: `linear-gradient(135deg, ${primaryColor}33, rgba(15,23,42,0.95))`,
        color: primaryColor,
      }}
      className={cn(
        "flex items-center justify-center rounded-xl border-2 font-display font-bold tracking-wider shadow-md",
        sizes[size]
      )}
    >
      {shortName}
    </div>
  );
}

export function CountdownRing({
  remaining,
  total,
  size = 112,
}: {
  remaining: number;
  total: number;
  size?: number;
}) {
  const pct = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - pct);
  const urgent = remaining <= 5 && remaining > 0;
  const color = remaining === 0 ? "#EF4444" : urgent ? "#FACC15" : "#00D4FF";

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(148,163,184,0.16)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={cn(
            "font-mono text-3xl font-bold leading-none",
            urgent ? "text-amber-500 animate-pulse" : remaining === 0 ? "text-rose-500" : "text-theme-primary"
          )}
        >
          {remaining}
        </span>
        <span className="mt-1 text-[10px] uppercase tracking-widest text-theme-muted">SEC</span>
      </div>
    </div>
  );
}

export function ToastContainer() {
  const { toasts, dismiss } = useToastStore();
  if (toasts.length === 0) return null;

  const iconMap = {
    info: <Info className="h-4 w-4 text-cyan-400" />,
    success: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
    error: <AlertTriangle className="h-4 w-4 text-rose-400" />,
    gold: <Trophy className="h-4 w-4 text-amber-400" />,
  };

  const borderMap = {
    info: "border-cyan-500/40",
    success: "border-emerald-500/40",
    error: "border-rose-500/50",
    gold: "border-amber-400/60",
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {toasts.map((t) => {
        const v = t.variant || "info";
        return (
          <div
            key={t.id}
            className={cn(
              "broadcast-card flex items-start gap-3 rounded-xl border p-3.5 shadow-2xl",
              borderMap[v]
            )}
          >
            <div className="mt-0.5 shrink-0">{iconMap[v]}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-theme-primary">{t.title}</p>
              {t.description && <p className="mt-0.5 text-xs text-theme-secondary">{t.description}</p>}
            </div>
            <button onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
