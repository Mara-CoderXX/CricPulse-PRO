import { create } from "zustand";

export type SellerThemeMode = "dark" | "light" | "system";
export type SellerAccentColor = "amber" | "sky" | "emerald" | "violet";
export type SellerSidebarStyle = "surface" | "obsidian" | "slate";

interface SellerThemePrefs {
  mode: SellerThemeMode;
  accent: SellerAccentColor;
  sidebarStyle: SellerSidebarStyle;
  setMode: (mode: SellerThemeMode) => void;
  setAccent: (accent: SellerAccentColor) => void;
  setSidebarStyle: (style: SellerSidebarStyle) => void;
  resetDefaults: () => void;
}

const STORAGE_KEY = "cricpulse_seller_theme";

function loadSaved(): { mode: SellerThemeMode; accent: SellerAccentColor; sidebarStyle: SellerSidebarStyle } {
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        mode: parsed.mode === "light" || parsed.mode === "system" || parsed.mode === "dark" ? parsed.mode : "dark",
        accent: ["amber", "sky", "emerald", "violet"].includes(parsed.accent) ? parsed.accent : "amber",
        sidebarStyle: ["surface", "obsidian", "slate"].includes(parsed.sidebarStyle) ? parsed.sidebarStyle : "surface",
      };
    }
  } catch {
    // ignore
  }
  return { mode: "dark", accent: "amber", sidebarStyle: "surface" };
}

function persist(next: { mode: SellerThemeMode; accent: SellerAccentColor; sidebarStyle: SellerSidebarStyle }) {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

const initial = loadSaved();

export const useSellerThemeStore = create<SellerThemePrefs>((set, get) => ({
  mode: initial.mode,
  accent: initial.accent,
  sidebarStyle: initial.sidebarStyle,

  setMode: (mode) => {
    const next = { mode, accent: get().accent, sidebarStyle: get().sidebarStyle };
    persist(next);
    set({ mode });
  },

  setAccent: (accent) => {
    const next = { mode: get().mode, accent, sidebarStyle: get().sidebarStyle };
    persist(next);
    set({ accent });
  },

  setSidebarStyle: (sidebarStyle) => {
    const next = { mode: get().mode, accent: get().accent, sidebarStyle };
    persist(next);
    set({ sidebarStyle });
  },

  resetDefaults: () => {
    const def = { mode: "dark" as const, accent: "amber" as const, sidebarStyle: "surface" as const };
    persist(def);
    set(def);
  },
}));
