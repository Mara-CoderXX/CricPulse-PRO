import { useThemeStore } from "@/stores/useThemeStore";

export function StadiumAtmosphere() {
  const { theme } = useThemeStore();
  const isLight = theme === "light";

  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none" aria-hidden="true">
      {/* Restraint cricket ground hairline watermark (zero neon glare behind UI copy) */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 h-full w-full"
        opacity={isLight ? 0.06 : 0.04}
      >
        <ellipse
          cx="720"
          cy="760"
          rx="620"
          ry="235"
          fill="none"
          stroke={isLight ? "#0f172a" : "#94a3b8"}
          strokeWidth="2"
          strokeDasharray="10 8"
        />
        <ellipse
          cx="720"
          cy="760"
          rx="340"
          ry="130"
          fill="none"
          stroke={isLight ? "#0f172a" : "#94a3b8"}
          strokeWidth="1.5"
        />
        <polygon
          points="688,690 752,690 778,840 662,840"
          fill="none"
          stroke={isLight ? "#0f172a" : "#94a3b8"}
          strokeWidth="1.5"
        />
      </svg>
    </div>
  );
}
