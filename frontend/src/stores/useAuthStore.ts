import { create } from "zustand";
import { ApiError, apiFetch, getAuthToken } from "@/lib/api";
import type { User } from "@/types";

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  setSession: (token: string, user: User, refreshToken?: string) => void;
  fetchMe: () => Promise<void>;
  logout: () => Promise<void>;
  hasRole: (...roles: string[]) => boolean;
  hasPermission: (perm: string) => boolean;
}

const safeGet = (key: string): string | null => {
  try {
    if (typeof window !== "undefined" && window.localStorage && typeof window.localStorage.getItem === "function") {
      return window.localStorage.getItem(key);
    }
  } catch {
    // ignore
  }
  return null;
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: (() => {
    try {
      const raw = safeGet("cricpulse_user");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })(),
  token: safeGet("cricpulse_token"),
  isLoading: false,

  setSession: (token, user, refreshToken) => {
    localStorage.setItem("cricpulse_token", token);
    localStorage.setItem("cricpulse_user", JSON.stringify(user));
    if (refreshToken) {
      localStorage.setItem("cricpulse_refresh_token", refreshToken);
    }
    set({ token, user });
  },

  fetchMe: async () => {
    const token = get().token || getAuthToken();
    if (!token) return;
    set({ isLoading: true });
    try {
      const user = await apiFetch<User>("/auth/me");
      const latestToken = getAuthToken() || token;
      localStorage.setItem("cricpulse_user", JSON.stringify(user));
      set({ token: latestToken, user, isLoading: false });
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 401) {
        localStorage.removeItem("cricpulse_token");
        localStorage.removeItem("cricpulse_refresh_token");
        localStorage.removeItem("cricpulse_user");
        set({ token: null, user: null, isLoading: false });
      } else {
        set({ isLoading: false });
      }
    }
  },

  logout: async () => {
    try {
      if (get().token) {
        await apiFetch("/auth/logout", { method: "POST" });
      }
    } catch {
      // clear locally regardless
    }
    localStorage.removeItem("cricpulse_token");
    localStorage.removeItem("cricpulse_refresh_token");
    localStorage.removeItem("cricpulse_user");
    set({ token: null, user: null });
  },

  hasRole: (...roles) => {
    const u = get().user;
    if (!u) return false;
    if (u.role_name === "super_admin" || u.role_name === "org_admin") return true;
    return roles.includes(u.role_name);
  },

  hasPermission: (perm) => {
    const u = get().user;
    if (!u) return false;
    const perms = u.permissions || [];
    return perms.includes("*") || perms.includes(perm);
  },
}));

if (typeof window !== "undefined") {
  window.addEventListener("cricpulse:auth-refreshed", ((evt: CustomEvent) => {
    const data = evt.detail;
    if (data?.access_token && data?.user) {
      useAuthStore.setState({ token: data.access_token, user: data.user });
    }
  }) as EventListener);
}
