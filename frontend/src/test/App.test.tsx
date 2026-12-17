import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { formatINR } from "@/lib/utils";
import { LoginPage } from "@/pages/AuthPages";
import { LiveHubPage } from "@/pages/LiveHubPage";

// Mock WebSocket for jsdom environment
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

describe("CricPulse Pro Frontend", () => {
  it("formats Indian currency correctly", () => {
    expect(formatINR(500000)).toBe("₹5,00,000");
    expect(formatINR(10000000, true)).toBe("₹1.00 Cr");
    expect(formatINR(250000, true)).toBe("₹2.50 L");
  });

  it("renders LoginPage with quick demo role switcher", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Sign In to CricPulse/i)).toBeInTheDocument();
    expect(screen.getByText(/Quick Demo Role Switcher/i)).toBeInTheDocument();
    expect(screen.getByText("Auctioneer")).toBeInTheDocument();
  });

  it("renders LiveHubPage broadcast hero", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <LiveHubPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/LIVE CRICKET AUCTION/i)).toBeInTheDocument();
    expect(screen.getByText(/Open Projector Display/i)).toBeInTheDocument();
  });
});
