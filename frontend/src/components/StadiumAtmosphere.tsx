import { useThemeStore } from "@/stores/useThemeStore";

export function StadiumAtmosphere() {
  const { theme } = useThemeStore();
  const isLight = theme === "light";

  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none">
      {/* Stadium Floodlight Beams */}
      <div
        className="absolute -left-24 -top-24 h-[520px] w-[520px] rounded-full blur-3xl transition-opacity"
        style={{
          background: isLight
            ? "radial-gradient(circle, rgba(14,165,233,0.34), transparent 70%)"
            : "radial-gradient(circle, rgba(0,212,255,0.28), transparent 70%)",
        }}
      />
      <div
        className="absolute -right-24 -top-24 h-[520px] w-[520px] rounded-full blur-3xl transition-opacity"
        style={{
          background: isLight
            ? "radial-gradient(circle, rgba(139,92,246,0.28), transparent 70%)"
            : "radial-gradient(circle, rgba(168,85,247,0.30), transparent 70%)",
        }}
      />

      {/* Cricket Stadium Oval Field & 22-Yard Pitch SVG */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="turfOval" cx="50%" cy="78%" r="60%">
            <stop offset="0%" stopColor={isLight ? "rgba(16, 185, 129, 0.34)" : "rgba(16, 185, 129, 0.24)"} />
            <stop offset="55%" stopColor={isLight ? "rgba(5, 150, 105, 0.20)" : "rgba(6, 78, 59, 0.22)"} />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
          <linearGradient id="beamL" x1="0%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor={isLight ? "rgba(56, 189, 248, 0.28)" : "rgba(0, 212, 255, 0.22)"} />
            <stop offset="100%" stopColor="transparent" />
          </linearGradient>
          <linearGradient id="beamR" x1="100%" y1="0%" x2="20%" y2="100%">
            <stop offset="0%" stopColor={isLight ? "rgba(168, 85, 247, 0.24)" : "rgba(168, 85, 247, 0.22)"} />
            <stop offset="100%" stopColor="transparent" />
          </linearGradient>
        </defs>

        {/* Stadium Floodlight Cones */}
        <polygon points="80,0 240,0 780,760 220,760" fill="url(#beamL)" />
        <polygon points="1360,0 1200,0 660,760 1220,760" fill="url(#beamR)" />

        {/* Floodlight Tower Heads */}
        <g opacity={isLight ? "0.45" : "0.65"}>
          <rect x="64" y="18" width="90" height="20" rx="5" fill="#0284c7" />
          <circle cx="82" cy="28" r="4" fill="#ffffff" />
          <circle cx="100" cy="28" r="4" fill="#ffffff" />
          <circle cx="118" cy="28" r="4" fill="#ffffff" />
          <circle cx="136" cy="28" r="4" fill="#ffffff" />

          <rect x="1286" y="18" width="90" height="20" rx="5" fill="#7c3aed" />
          <circle cx="1304" cy="28" r="4" fill="#ffffff" />
          <circle cx="1322" cy="28" r="4" fill="#ffffff" />
          <circle cx="1340" cy="28" r="4" fill="#ffffff" />
          <circle cx="1358" cy="28" r="4" fill="#ffffff" />
        </g>

        {/* Stadium Oval Turf & Boundary */}
        <ellipse cx="720" cy="760" rx="680" ry="270" fill="url(#turfOval)" />
        <ellipse
          cx="720"
          cy="760"
          rx="620"
          ry="235"
          fill="none"
          stroke={isLight ? "rgba(5, 150, 105, 0.35)" : "rgba(52, 211, 153, 0.25)"}
          strokeWidth="3"
          strokeDasharray="10 8"
        />
        {/* 30-Yard Inner Circle */}
        <ellipse
          cx="720"
          cy="760"
          rx="340"
          ry="130"
          fill="none"
          stroke={isLight ? "rgba(255, 255, 255, 0.55)" : "rgba(255, 255, 255, 0.16)"}
          strokeWidth="2"
        />

        {/* 22-Yard Cricket Pitch Strip */}
        <g opacity={isLight ? "0.55" : "0.35"}>
          <polygon
            points="688,690 752,690 778,840 662,840"
            fill={isLight ? "#fde68a" : "#d97706"}
            stroke="#ffffff"
            strokeWidth="2"
          />
          {/* Popping Creases */}
          <line x1="678" y1="712" x2="762" y2="712" stroke="#ffffff" strokeWidth="2" />
          <line x1="668" y1="816" x2="772" y2="816" stroke="#ffffff" strokeWidth="2" />
          {/* Stumps Silhouette */}
          <line x1="714" y1="696" x2="714" y2="676" stroke="#ffffff" strokeWidth="2.5" />
          <line x1="720" y1="696" x2="720" y2="676" stroke="#ffffff" strokeWidth="2.5" />
          <line x1="726" y1="696" x2="726" y2="676" stroke="#ffffff" strokeWidth="2.5" />
        </g>
      </svg>
    </div>
  );
}
