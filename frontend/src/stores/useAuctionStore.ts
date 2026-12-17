import { create } from "zustand";
import { apiFetch } from "@/lib/api";
import { getWsUrl } from "@/lib/utils";
import type { AuctionState } from "@/types";

interface AuctionStore {
  state: AuctionState | null;
  connected: boolean;
  lastEvent: string | null;
  tournamentId: number | null;
  connect: (tournamentId: number) => void;
  disconnect: () => void;
  refreshState: (tournamentId: number) => Promise<void>;
}

let socket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let pingTimer: number | null = null;
let activeTournamentId: number | null = null;
let reconnectAttempts = 0;

function clearTimers() {
  if (reconnectTimer) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
}

export const useAuctionStore = create<AuctionStore>((set, get) => ({
  state: null,
  connected: false,
  lastEvent: null,
  tournamentId: null,

  refreshState: async (tournamentId: number) => {
    const fresh = await apiFetch<AuctionState>(`/auction/${tournamentId}/state`);
    set({ state: fresh, tournamentId });
  },

  connect: (tournamentId: number) => {
    if (socket && activeTournamentId === tournamentId && socket.readyState <= WebSocket.OPEN) {
      return;
    }
    get().disconnect();
    activeTournamentId = tournamentId;
    set({ tournamentId });

    const openSocket = () => {
      if (activeTournamentId !== tournamentId) return;
      const ws = new WebSocket(getWsUrl(`/ws/auction/${tournamentId}`));
      socket = ws;

      ws.onopen = () => {
        reconnectAttempts = 0;
        set({ connected: true });
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send("ping");
          }
        }, 15000);
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          const { event, data } = payload;
          if (!event || event === "pong") return;

          if (event === "countdown.updated") {
            set((s) => ({
              lastEvent: event,
              state: s.state
                ? { ...s.state, countdown_remaining: data.countdown_remaining }
                : s.state,
            }));
            return;
          }

          if (event === "team.purse.updated" && data?.teams) {
            set((s) => ({
              lastEvent: event,
              state: s.state ? { ...s.state, teams: data.teams } : s.state,
            }));
            return;
          }

          if (data && typeof data === "object" && "session_id" in data) {
            set({ state: data as AuctionState, lastEvent: event });
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        clearTimers();
        set({ connected: false });
        if (activeTournamentId === tournamentId) {
          const delay = Math.min(1000 * Math.pow(1.5, reconnectAttempts), 8000);
          reconnectAttempts += 1;
          reconnectTimer = window.setTimeout(openSocket, delay);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    // Fetch authoritative REST state immediately as well
    get().refreshState(tournamentId).catch(() => {});
    openSocket();
  },

  disconnect: () => {
    activeTournamentId = null;
    clearTimers();
    if (socket) {
      socket.onclose = null;
      socket.close();
      socket = null;
    }
    set({ connected: false });
  },
}));
