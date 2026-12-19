import { create } from "zustand";
import { apiFetch, getAuthToken } from "@/lib/api";
import { getWsUrl } from "@/lib/utils";
import type { AuctionState } from "@/types";

interface AuctionStore {
  state: AuctionState | null;
  connected: boolean;
  isStale: boolean;
  lastSeq: number;
  lastEvent: string | null;
  tournamentId: number | null;
  connect: (tournamentId: number, mode?: "auto" | "public") => void;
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
  isStale: false,
  lastSeq: 0,
  lastEvent: null,
  tournamentId: null,

  refreshState: async (tournamentId: number) => {
    const fresh = await apiFetch<AuctionState>(`/auction/${tournamentId}/state`);
    set({ state: fresh, tournamentId, lastSeq: fresh.seq ?? 0, isStale: false });
  },

  connect: (tournamentId: number, mode: "auto" | "public" = "auto") => {
    if (socket && activeTournamentId === tournamentId && socket.readyState <= WebSocket.OPEN) {
      return;
    }
    get().disconnect();
    activeTournamentId = tournamentId;
    set({ tournamentId, isStale: false });

    const openSocket = () => {
      if (activeTournamentId !== tournamentId) return;
      const token = mode === "public" ? null : getAuthToken();
      const wsPath = token
        ? `/ws/auction/${tournamentId}?token=${encodeURIComponent(token)}`
        : `/ws/public/auction/${tournamentId}`;
      const ws = new WebSocket(getWsUrl(wsPath));
      socket = ws;

      ws.onopen = () => {
        reconnectAttempts = 0;
        set({ connected: true, isStale: false });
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

          const incomingSeq = typeof data?.seq === "number" ? data.seq : null;
          const prevSeq = get().lastSeq;

          if (event !== "state.sync" && incomingSeq !== null) {
            if (incomingSeq < prevSeq) {
              return; // Ignore out-of-order stale frame
            }
            if (prevSeq > 0 && incomingSeq > prevSeq + 1) {
              // Gap detected -> resync cleanly
              set({ isStale: true });
              if (ws.readyState === WebSocket.OPEN) {
                ws.send("sync");
              } else {
                get().refreshState(tournamentId).catch(() => {});
              }
              return;
            }
          }

          if (event === "team.purse.updated" && data?.teams) {
            set((s) => ({
              lastEvent: event,
              lastSeq: incomingSeq ?? s.lastSeq,
              isStale: false,
              state: s.state ? { ...s.state, teams: data.teams } : s.state,
            }));
            return;
          }

          if (data && typeof data === "object" && "session_id" in data) {
            set({
              state: data as AuctionState,
              lastEvent: event,
              lastSeq: incomingSeq ?? get().lastSeq,
              isStale: false,
            });
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = (evt) => {
        clearTimers();
        const isAuthOrAccessFatal = evt?.code === 4401 || evt?.code === 4403 || evt?.code === 4404;
        set({ connected: false, isStale: !isAuthOrAccessFatal });
        if (isAuthOrAccessFatal) {
          activeTournamentId = null;
          return;
        }
        if (activeTournamentId === tournamentId) {
          const delay = Math.min(1000 * Math.pow(1.5, reconnectAttempts), 8000);
          reconnectAttempts += 1;
          reconnectTimer = window.setTimeout(openSocket, delay);
        }
      };

      ws.onerror = () => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      };
    };

    if (mode !== "public") {
      get().refreshState(tournamentId).catch(() => {});
    }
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
