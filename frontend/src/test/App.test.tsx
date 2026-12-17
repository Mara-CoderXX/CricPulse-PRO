import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { formatINR } from "@/lib/utils";
import { LoginPage } from "@/pages/AuthPages";
import { LiveHubPage } from "@/pages/LiveHubPage";
import { SellerPage } from "@/pages/SellerPage";
import { MatchCenterPage } from "@/pages/MatchCenterPage";
import { useThemeStore } from "@/stores/useThemeStore";

class MockWebSocket {
  static OPEN = 1;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: any) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send() {}
  close() {}
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", MockWebSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => [],
    })
  );
});

describe("CricPulse Pro League OS Frontend", () => {
  it("formats Indian currency correctly", () => {
    expect(formatINR(500000)).toBe("₹5,00,000");
    expect(formatINR(10000000, true)).toBe("₹1.00 Cr");
    expect(formatINR(250000, true)).toBe("₹2.50 L");
  });

  it("switches themes dynamically and updates document attribute", () => {
    useThemeStore.getState().setTheme("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    useThemeStore.getState().setTheme("night");
    expect(document.documentElement.getAttribute("data-theme")).toBe("night");
    useThemeStore.getState().setTheme("light");
  });

  it("renders LoginPage with streamlined 5-role quick switcher", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Sign In to CricPulse/i)).toBeInTheDocument();
    expect(screen.getByText("Operator")).toBeInTheDocument();
    expect(screen.getByText("Super Admin")).toBeInTheDocument();
  });

  it("renders LiveHubPage decoupled from commercial seller storefront", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <LiveHubPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/LIVE CRICKET AUCTION/i)).toBeInTheDocument();
    expect(screen.queryByText(/Plans & Seller Store/i)).not.toBeInTheDocument();
  });

  it("renders standalone SellerPage with 3-USP showcase and Razorpay/Resend checkout", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SellerPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Experience All 3 Core USPs Live/i)).toBeInTheDocument();
    expect(screen.getByText(/Buy License & Email Receipt/i)).toBeInTheDocument();
  });

  it("renders MatchCenterPage with live scorer and points table tabs", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MatchCenterPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Match Management & Live Commentary/i)).toBeInTheDocument();
    expect(screen.getByText("Points Table & NRR")).toBeInTheDocument();
  });
});
