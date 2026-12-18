import { create } from "zustand";
import { apiFetch } from "@/lib/api";
import type { InterfaceMode, OrganisationEntitlements } from "@/types";

interface EntitlementState {
  entitlements: OrganisationEntitlements | null;
  interfaceMode: InterfaceMode;
  isLoading: boolean;
  fetchEntitlements: () => Promise<void>;
  setInterfaceMode: (mode: InterfaceMode, setAsOrgDefault?: boolean) => Promise<void>;
  hasFeature: (featureKey: string) => boolean;
  clear: () => void;
}

const savedMode = ((): InterfaceMode => {
  try {
    const val = window.localStorage?.getItem("cricpulse_interface_mode");
    if (val === "simple" || val === "advanced" || val === "professional") return val;
  } catch {
    // ignore
  }
  return "simple";
})();

export const useEntitlementStore = create<EntitlementState>((set, get) => ({
  entitlements: null,
  interfaceMode: savedMode,
  isLoading: false,

  fetchEntitlements: async () => {
    set({ isLoading: true });
    try {
      const [ent, settingsData] = await Promise.all([
        apiFetch<OrganisationEntitlements>("/subscriptions/entitlements"),
        apiFetch<{ effective_interface_mode?: InterfaceMode }>("/settings").catch(() => null),
      ]);
      const mode = settingsData?.effective_interface_mode || get().interfaceMode || "simple";
      try {
        window.localStorage?.setItem("cricpulse_interface_mode", mode);
      } catch {
        // ignore
      }
      set({ entitlements: ent, interfaceMode: mode, isLoading: false });
    } catch {
      set({ isLoading: false });
    }
  },

  setInterfaceMode: async (mode, setAsOrgDefault = false) => {
    await apiFetch("/settings/interface-mode", {
      method: "PUT",
      body: JSON.stringify({ interface_mode: mode, set_as_org_default: setAsOrgDefault }),
    });
    try {
      window.localStorage?.setItem("cricpulse_interface_mode", mode);
    } catch {
      // ignore
    }
    set({ interfaceMode: mode });
  },

  hasFeature: (featureKey) => {
    const ent = get().entitlements;
    if (!ent || !Array.isArray(ent.enabled_features)) return true; // Avoid flicker before initial entitlement hydration; backend enforces strictly
    return ent.enabled_features.includes(featureKey);
  },

  clear: () => set({ entitlements: null, interfaceMode: "simple" }),
}));
