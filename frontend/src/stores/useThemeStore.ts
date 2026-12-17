import { create } from "zustand";

export type AppTheme = "light" | "night" | "gold" | "emerald";

export const THEME_OPTIONS: Array<{
  id: AppTheme;
  label: string;
  swatch: string;
}> = [
  { id: "light", label: "Broadcast Light", swatch: "#F8FAFC" },
  { id: "night", label: "Stadium Night", swatch: "#080E21" },
  { id: "gold", label: "Royal Gold", swatch: "#1A1438" },
  { id: "emerald", label: "Turf Emerald", swatch: "#06231C" },
];

function safeGetTheme(): AppTheme {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem("cricpulse_theme") as AppTheme | null;
      if (saved && ["light", "night", "gold", "emerald"].includes(saved)) {
        return saved;
      }
    }
  } catch {
    // ignore
  }
  return "light";
}

export function applyThemeToDocument(theme: AppTheme) {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
    if (theme === "light") {
      document.documentElement.classList.remove("dark");
    } else {
      document.documentElement.classList.add("dark");
    }
  }
}

interface ThemeState {
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
}

const initialTheme = safeGetTheme();
applyThemeToDocument(initialTheme);

export const useThemeStore = create<ThemeState>((set) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    try {
      window.localStorage?.setItem("cricpulse_theme", theme);
    } catch {
      // ignore
    }
    applyThemeToDocument(theme);
    set({ theme });
  },
}));
