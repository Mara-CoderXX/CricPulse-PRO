import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SettingsPage } from "@/pages/SettingsPage";
import { TeamDashboardPage } from "@/pages/TeamDashboardPage";
import { OnboardingPage } from "@/pages/OnboardingPage";
import { AdminDashboardPage } from "@/pages/AdminDashboardPage";
import { ForgotPasswordPage, LoginPage } from "@/pages/AuthPages";
import { TeamRegisterPage } from "@/pages/TeamRegisterPage";
import { SellerPortalPage } from "@/pages/SellerPortalPage";
import { BuyersPage } from "@/pages/BuyersPage";
import { AuctionOperatorPage } from "@/pages/AuctionOperatorPage";
import { Layout } from "@/components/Layout";
import { AppRoutes } from "@/App";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useThemeStore } from "@/stores/useThemeStore";
import { useSellerThemeStore } from "@/stores/useSellerThemeStore";

const makeQC = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe("CricPulse Pro Modular SaaS Frontend Suites", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders SettingsPage with Basic, Advanced, Snapshots, and Factory tabs respecting entitlements", async () => {
    useAuthStore.setState({
      token: "test-token",
      user: {
        id: 1,
        email: "admin@club.in",
        username: "admin",
        full_name: "Club Admin",
        role_name: "org_admin",
        role_display_name: "Organisation Admin",
        permissions: ["*"],
        is_active: true,
        is_verified: true,
        organisation_id: 1,
        organisation_name: "Village XI",
        interface_mode: "simple",
        onboarding_completed: true,
        created_at: new Date().toISOString(),
      },
    });
    useEntitlementStore.setState({
      interfaceMode: "simple",
      entitlements: {
        organisation_id: 1,
        organisation_name: "Village XI",
        organisation_status: "active",
        subscription_status: "active",
        is_active: true,
        days_remaining: 30,
        edition: { code: "starter", name: "Starter", support_level: "community" },
        active_addons: [],
        enabled_features: ["core_tournament", "live_scoring"],
        limits: { max_active_tournaments: 1, max_teams_per_tournament: 8, max_players_per_tournament: 120, max_users: 5 },
        usage: { active_tournaments: 1, max_teams_in_any_tournament: 4, max_players_in_any_tournament: 40, users: 2 },
        warnings: [],
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/settings")) {
          return new Response(
            JSON.stringify({
              organisation: { id: 1, name: "Village XI", org_type: "village_club", location: "Satara" },
              basic_settings: { language: "en-IN", timezone: "Asia/Kolkata" },
              advanced_settings: {},
              user_preference: { locale: "en-IN", timezone: "Asia/Kolkata" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText(/Workspace & Settings/i)).toBeInTheDocument();
    expect(screen.getByText(/Configuration Snapshots/i)).toBeInTheDocument();
    expect(screen.getByText(/Customer Factory Settings/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Customer Factory Settings/i));
    expect(screen.getByText(/Verify Password & Unlock Diagnostics/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Configuration Snapshots/i));
    await waitFor(() => {
      expect(screen.getByText(/Configuration Snapshot vs Database Backup/i)).toBeInTheDocument();
    });
  });

  it("renders OnboardingPage wizard and advances steps with autosave", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, opts?: RequestInit) => {
        if (url.includes("/api/onboarding/step") && opts?.method === "PUT") {
          return new Response(JSON.stringify({ current_step: 2, completed_steps: [1], warnings: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            organisation: { id: 2, name: "New Club", org_type: "village_club", default_interface_mode: "simple" },
            progress: { current_step: 1, completed_steps: [], draft_data: { org_name: "New Club" } },
            entitlements: { edition: { name: "Starter" }, subscription_status: "trialing", enabled_features: ["core_tournament"] },
            recommended_addons: [{ code: "addon_broadcast_studio", name: "Broadcast Studio", description: "OBS & RTMP", monthly_price_inr: 799 }],
            invitable_roles: [{ name: "scorer", display_name: "Match Scorer" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <OnboardingPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Welcome to CricPulse Pro/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText(/Save & Continue/i));
    await waitFor(() => {
      expect(screen.getByText(/Organisation Profile/i)).toBeInTheDocument();
    });
  });

  it("renders isolated SellerPortalPage login screen independently of customer session", () => {
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <SellerPortalPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText(/Seller Control Centre/i)).toBeInTheDocument();
    expect(screen.getByText(/Authenticate Seller Session/i)).toBeInTheDocument();
  });

  it("renders collapsible grouped Seller sidebar, breadcrumbs, and customer action menu", async () => {
    window.localStorage.setItem("cricpulse_seller_token", "seller-tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/seller/auth/me")) {
          return new Response(JSON.stringify({ id: 1, full_name: "Owner", email: "s@local", mfa_enabled: false }), { status: 200 });
        }
        if (url.includes("/api/seller/overview")) {
          return new Response(
            JSON.stringify({ total_customers: 2, active_customers: 2, trial_customers: 0, active_subscriptions: 2, suspended_organisations: 0, edition_distribution: { Starter: 2 }, recent_activities: [] }),
            { status: 200 }
          );
        }
        if (url.includes("/api/seller/customers")) {
          return new Response(
            JSON.stringify([{ id: 1, name: "Alpha Club", contact_email: "a@club.in", org_type: "village_club", status: "active", subscription_status: "active", edition: { code: "starter", name: "Starter" }, usage: { active_tournaments: 1, users: 3 }, limits: { max_active_tournaments: 1, max_users: 10 }, active_addons: [] }]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <SellerPortalPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Breadcrumb/i)).toBeInTheDocument();
      expect(screen.getByText(/Commercial/i)).toBeInTheDocument();
      expect(screen.getByText(/Platform Config/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Organisations"));
    await waitFor(() => {
      expect(screen.getByText("Alpha Club")).toBeInTheDocument();
    });
  });

  it("renders BuyersPage interactive demo & seller catalogue cleanly and isolates seller theme", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/public/catalogue")) {
          return new Response(
            JSON.stringify({
              editions: [{ code: "bidding_only", name: "Bidding Suite Only", monthly_price_inr: 1499, annual_price_inr: 14990, trial_days: 14, customer_description: "Standalone auctions", limits: { max_active_tournaments: 2 }, feature_keys: ["auction_engine"] }],
              addons: [],
              features: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <BuyersPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText(/Everything Your Cricket Tournament Needs/i)).toBeInTheDocument();
    expect(screen.getByText(/SIMULATED SANDBOX DATA/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText("Bidding Suite Only").length).toBeGreaterThanOrEqual(1);
    });

    // Simulate bid updates purse in isolated state and Reset works
    fireEvent.click(screen.getAllByText(/\+ Bid/i)[0]);
    expect(screen.getByText(/Holding: Deccan Strikers/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Reset Demo Data/i));
    expect(screen.getByText(/Open for bidding/i)).toBeInTheDocument();

    // Seller theme changes do NOT alter customer theme store
    useThemeStore.getState().setTheme("night");
    useSellerThemeStore.getState().setMode("light");
    useSellerThemeStore.getState().setAccent("emerald");
    expect(useThemeStore.getState().theme).toBe("night");
    expect(useSellerThemeStore.getState().mode).toBe("light");
  });

  it("hides Match nav for Bidding-only and hides Projector/Broadcast for non-broadcast player role", () => {
    useAuthStore.setState({
      token: "t",
      user: {
        id: 5,
        email: "p@club.in",
        username: "player1",
        full_name: "Player One",
        role_name: "player",
        role_display_name: "Player",
        permissions: ["player.view"],
        is_active: true,
        is_verified: true,
        interface_mode: "professional",
        onboarding_completed: true,
        created_at: new Date().toISOString(),
      },
    });
    useEntitlementStore.setState({
      interfaceMode: "professional",
      entitlements: {
        organisation_id: 1,
        organisation_name: "Bid Club",
        organisation_status: "active",
        subscription_status: "active",
        is_active: true,
        days_remaining: 30,
        active_addons: [],
        enabled_features: ["core_tournament", "auction_engine", "broadcast_studio"],
        limits: {},
        usage: {},
        warnings: [],
      },
    });

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Layout><div>child</div></Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.queryByText(/Match Centre/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Broadcast Studio/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Projector/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Player Portal/i)).toBeInTheDocument();
  });

  it("shows My Profile & Password (no admin tabs) for team bidders and hides Match section from Team Portal & Nav", async () => {
    useAuthStore.setState({
      token: "team-token",
      user: {
        id: 12,
        email: "owner.alpha@cricpulse.local",
        username: "owner.alpha",
        full_name: "Alpha Team Owner",
        phone: "+91 9000011111",
        role_name: "team",
        role_display_name: "Franchise Team",
        permissions: ["team.view", "auction.bid"],
        is_active: true,
        is_verified: true,
        team_id: 1,
        team_name: "Deccan Titans",
        organisation_id: 1,
        organisation_name: "CricPulse League",
        interface_mode: "professional",
        onboarding_completed: true,
        locale: "en-IN",
        timezone: "Asia/Kolkata",
        created_at: new Date().toISOString(),
      },
    });
    useEntitlementStore.setState({
      interfaceMode: "professional",
      entitlements: {
        organisation_id: 1,
        organisation_name: "CricPulse League",
        organisation_status: "active",
        subscription_status: "active",
        is_active: true,
        days_remaining: 30,
        active_addons: [],
        enabled_features: ["core_tournament", "auction_engine", "live_scoring"],
        limits: {},
        usage: {},
        warnings: [],
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/entitlements/me")) {
          return new Response(
            JSON.stringify({
              organisation_id: 1,
              organisation_name: "CricPulse League",
              organisation_status: "active",
              subscription_status: "active",
              is_active: true,
              days_remaining: 30,
              active_addons: [],
              enabled_features: ["core_tournament", "auction_engine", "live_scoring"],
              limits: {},
              usage: {},
              warnings: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/auction/1/state")) {
          return new Response(
            JSON.stringify({
              tournament_id: 1,
              status: "idle",
              settings: { initial_purse: 10000000, min_squad_size: 11, max_squad_size: 18, countdown_seconds: 20, currency_symbol: "₹" },
              teams: [],
              recent_bids: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/teams/1")) {
          return new Response(
            JSON.stringify({
              id: 1,
              tournament_id: 1,
              name: "Deccan Titans",
              short_name: "DT",
              owner_name: "Alpha Owner",
              city: "Pune",
              team_code: "DT01",
              status: "approved",
              initial_purse: 10000000,
              remaining_purse: 8800000,
              spent_purse: 1200000,
              players_count: 2,
              bidders: [],
              squad: [],
              purse_transactions: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    const { unmount } = render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText(/My Profile & Account Security/i)).toBeInTheDocument();
    expect(screen.getByText(/Save Personal Profile/i)).toBeInTheDocument();
    expect(screen.getByText(/Update Password/i)).toBeInTheDocument();
    expect(screen.getByText(/Send Reset Token/i)).toBeInTheDocument();
    expect(screen.queryByText(/Basic Settings/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Customer Factory Settings/i)).not.toBeInTheDocument();
    unmount();

    const { unmount: unmountLayout } = render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Layout><div>body</div></Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.queryByText(/Match Centre/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Team Portal/i)).toBeInTheDocument();
    unmountLayout();

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <TeamDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Live Team Bidding Pad/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Match Squad & Fixtures/i)).not.toBeInTheDocument();
  });

  it("renders Seller MFA QR setup, recovery regeneration, and Disable TOTP MFA controls", async () => {
    window.localStorage.setItem("cricpulse_seller_token", "seller-tok");
    let mfaEnabled = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/seller/auth/me")) {
          return new Response(
            JSON.stringify({ id: 1, full_name: "Owner", email: "s@local", mfa_enabled: mfaEnabled }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/seller/auth/mfa/disable")) {
          mfaEnabled = false;
          return new Response(JSON.stringify({ mfa_enabled: false }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/seller/auth/mfa/setup")) {
          return new Response(
            JSON.stringify({
              secret: "JBSWY3DPEHPK3PXP",
              otpauth_uri: "otpauth://totp/CricPulse",
              qr_data_uri: "data:image/png;base64,iVBORw0KGgo=",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/seller/overview")) {
          return new Response(
            JSON.stringify({ total_customers: 1, active_customers: 1, trial_customers: 0, active_subscriptions: 1, suspended_organisations: 0, edition_distribution: {}, recent_activities: [] }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/seller/inquiries")) {
          return new Response(JSON.stringify({ new_count: 0, items: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <SellerPortalPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Profile & Security/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText(/Profile & Security/i));

    await waitFor(() => {
      expect(screen.getByText(/Disable TOTP MFA/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Regenerate Recovery Codes/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/6-digit Code or Recovery Code/i), { target: { value: "123456" } });
    const pwInputs = screen.getAllByPlaceholderText(/Current Seller Password/i);
    fireEvent.change(pwInputs[1], { target: { value: "Seller@2026" } });
    fireEvent.click(screen.getByRole("button", { name: /^Disable MFA$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Configure TOTP MFA/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Configure TOTP MFA/i));
    await waitFor(() => {
      expect(screen.getByAltText(/TOTP MFA QR Code/i)).toBeInTheDocument();
    });
  });

  it("prefills password reset and bidder pass activation tokens from email URL query parameters", () => {
    const { unmount } = render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={["/forgot-password?token=email-tok-999"]}>
          <ForgotPasswordPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByPlaceholderText(/Reset Token/i)).toHaveValue("email-tok-999");
    expect(screen.getByRole("button", { name: /Confirm Password Reset/i })).toBeInTheDocument();
    unmount();

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={["/register/team?pass_code=BP-DT-01&activation_token=act-tok-777"]}>
          <TeamRegisterPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByDisplayValue("BP-DT-01")).toBeInTheDocument();
    expect(screen.getByDisplayValue("act-tok-777")).toBeInTheDocument();
  });

  it("shows Continue with Google when enabled and exchanges OAuth session cookie on callback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/system/public-config")) {
          return new Response(JSON.stringify({ demo_mode: false, google_oauth_enabled: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/auth/refresh")) {
          return new Response(
            JSON.stringify({
              access_token: "oauth-jwt",
              refresh_token: "oauth-ref",
              user: {
                id: 50,
                email: "oauth.fan@gmail.com",
                username: "oauth_fan",
                full_name: "OAuth Fan",
                role_name: "viewer",
                role_display_name: "Viewer",
                permissions: [],
                is_active: true,
                is_verified: true,
                oauth_providers: ["google"],
                created_at: new Date().toISOString(),
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={["/login?oauth=success"]}>
          <LoginPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Continue with Google/i })).toBeInTheDocument();
      expect(useAuthStore.getState().token).toBe("oauth-jwt");
    });
  });

  it("renders Billing & Plan upgrades and org payment history for org_admin", async () => {
    useAuthStore.setState({
      token: "org-admin-tok",
      user: {
        id: 1,
        email: "admin@club.in",
        username: "admin",
        full_name: "Club Admin",
        role_name: "org_admin",
        role_display_name: "Organisation Admin",
        permissions: ["*"],
        is_active: true,
        is_verified: true,
        organisation_id: 1,
        organisation_name: "Village XI",
        interface_mode: "simple",
        onboarding_completed: true,
        created_at: new Date().toISOString(),
      },
    });
    useEntitlementStore.setState({
      interfaceMode: "simple",
      entitlements: {
        organisation_id: 1,
        organisation_name: "Village XI",
        organisation_status: "active",
        subscription_status: "active",
        is_active: true,
        days_remaining: 25,
        edition: { code: "starter", name: "CricPulse Starter", support_level: "community" },
        active_addons: [],
        enabled_features: ["core_tournament"],
        limits: { max_active_tournaments: 1, max_teams_per_tournament: 8, max_players_per_tournament: 120, max_users: 5 },
        usage: { active_tournaments: 1, max_teams_in_any_tournament: 4, max_players_in_any_tournament: 40, users: 2 },
        warnings: [],
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/payments/config")) {
          return new Response(
            JSON.stringify({ razorpay_enabled: true, razorpay_key_id: "rzp_test_1", stripe_enabled: true, any_gateway_enabled: true, currency: "INR" }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/public/catalogue")) {
          return new Response(
            JSON.stringify({
              editions: [
                {
                  code: "starter",
                  name: "CricPulse Starter",
                  monthly_price_inr: 1999,
                  annual_price_inr: 19990,
                  description: "Starter club plan",
                  feature_keys: ["core_tournament", "broadcast_studio"],
                },
                {
                  code: "league",
                  name: "CricPulse League",
                  monthly_price_inr: 2999,
                  annual_price_inr: 29990,
                  description: "Multi-team leagues",
                  feature_keys: ["core_tournament", "advanced_reports"],
                },
              ],
              addons: [
                {
                  code: "addon_broadcast_studio",
                  name: "Broadcast Studio Pack",
                  monthly_price_inr: 3999,
                  annual_price_inr: 39990,
                  description: "Broadcast cameras",
                  feature_keys: ["broadcast_studio"],
                  dependencies: ["core_tournament"],
                },
                {
                  code: "addon_financial_suite",
                  name: "Financial & Sponsor Suite",
                  monthly_price_inr: 2499,
                  annual_price_inr: 24990,
                  description: "Finance & sponsors",
                  feature_keys: ["financial_suite", "sponsor_manager", "advanced_reports"],
                  dependencies: ["core_tournament"],
                },
              ],
              features: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/payments/history")) {
          return new Response(
            JSON.stringify([{ transaction_uid: "PAY-ABC123", item_name: "CricPulse League", billing_cycle: "monthly", provider: "razorpay", amount_inr: 2999, status: "paid" }]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByText(/Billing & Plan/i));
    await waitFor(() => {
      expect(screen.getByText(/Subscription, Upgrades & Add-Ons/i)).toBeInTheDocument();
      expect(screen.getByText("PAY-ABC123")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Select Plan \(\+Cart\)/i })).toBeInTheDocument();
    });

    // Add League plan + stack Financial Suite (partial overlap on advanced_reports) -> Subscription Cart enables Razorpay/Stripe
    fireEvent.click(screen.getByRole("button", { name: /Select Plan \(\+Cart\)/i }));
    const addBtns = screen.getAllByRole("button", { name: /Add to Cart/i });
    fireEvent.click(addBtns[1]); // Financial & Sponsor Suite
    await waitFor(() => {
      expect(screen.getByText(/Base Plan: CricPulse League/i)).toBeInTheDocument();
      expect(screen.getByText(/Add-On: Financial & Sponsor Suite/i)).toBeInTheDocument();
      expect(screen.getByText(/Partial overlap: advanced_reports already included/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Proceed to Pay \(Razorpay\)/i })).toBeEnabled();
      expect(screen.getByRole("button", { name: /Proceed to Pay \(Stripe\)/i })).toBeEnabled();
    });
  });

  it("builds BuyersPage Smart Cart (1 plan max, blocks redundant add-on) before opening Checkout modal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/public/catalogue")) {
          return new Response(
            JSON.stringify({
              editions: [
                {
                  code: "starter",
                  name: "CricPulse Starter",
                  monthly_price_inr: 1999,
                  annual_price_inr: 19990,
                  description: "Club starter plan",
                  limits: { max_active_tournaments: 1, max_teams_per_tournament: 8, max_players_per_tournament: 120 },
                  feature_keys: ["core_tournament", "broadcast_studio"],
                },
                {
                  code: "match_only",
                  name: "Match Management Only",
                  monthly_price_inr: 1999,
                  annual_price_inr: 19990,
                  description: "Matches without auctions",
                  limits: { max_active_tournaments: 3, max_teams_per_tournament: 20, max_players_per_tournament: 400 },
                  feature_keys: ["core_tournament", "live_scoring", "advanced_reports"],
                },
              ],
              addons: [
                {
                  code: "addon_broadcast_studio",
                  name: "Broadcast Studio Pack",
                  monthly_price_inr: 3999,
                  annual_price_inr: 39990,
                  description: "Broadcast cameras",
                  feature_keys: ["broadcast_studio"],
                  dependencies: ["core_tournament"],
                },
              ],
              features: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/payments/config")) {
          return new Response(
            JSON.stringify({ razorpay_enabled: true, razorpay_key_id: "rzp_test_1", stripe_enabled: false, any_gateway_enabled: true }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <BuyersPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /Add Plan to Cart/i })).toHaveLength(2);
    });
    const planBtns = screen.getAllByRole("button", { name: /Add Plan to Cart/i });
    fireEvent.click(planBtns[0]); // Select Starter (includes broadcast_studio)

    // Clicking Broadcast Studio add-on does not add it because Starter already includes broadcast_studio
    fireEvent.click(screen.getByRole("button", { name: /Add Add-on to Cart/i }));
    expect(screen.queryByText(/Add-On: Broadcast Studio Pack/i)).not.toBeInTheDocument();

    // Selecting Match Management Only replaces Starter (at most 1 base edition) and allows Broadcast add-on
    fireEvent.click(screen.getByRole("button", { name: /Add Plan to Cart/i }));
    fireEvent.click(screen.getByRole("button", { name: /Add Add-on to Cart/i }));

    await waitFor(() => {
      expect(screen.getByText(/Your Subscription Cart/i)).toBeInTheDocument();
      expect(screen.getByText(/Base Plan: Match Management Only/i)).toBeInTheDocument();
      expect(screen.getByText(/Add-On: Broadcast Studio Pack/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Proceed to Pay/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/Complete Your Order/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Your Full Name")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("admin@club.in")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Organisation Name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pay via Razorpay/i })).toBeInTheDocument();
  });

  it("displays authoritative OrganisationSubscription edition and days_remaining in Super Admin header", async () => {
    useAuthStore.setState({
      token: "admin-tok",
      user: {
        id: 1,
        email: "super@cricpulse.local",
        username: "superadmin",
        full_name: "Super Admin",
        role_name: "super_admin",
        role_display_name: "Super Admin",
        permissions: ["*"],
        is_active: true,
        is_verified: true,
        organisation_id: 1,
        organisation_name: "CricPulse League",
        interface_mode: "professional",
        onboarding_completed: true,
        created_at: new Date().toISOString(),
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/subscriptions/status")) {
          return new Response(
            JSON.stringify({
              has_active_subscription: true,
              license: { plan_name: "District & City Pro", days_remaining: 178, license_key: "CRIC-OLD", organization_name: "CricPulse" },
              entitlements: { is_active: true, edition: { code: "league", name: "CricPulse League" }, days_remaining: 30, subscription_status: "active", organisation_name: "CricPulse League" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <AdminDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Plan: CricPulse League \(30d\)/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/178d/i)).not.toBeInTheDocument();

    // Open Subscription tab and verify modernised Renew/Add-ons UI replaces primary legacy License Key card
    fireEvent.click(screen.getByRole("button", { name: /Subscription/i }));
    await waitFor(() => {
      expect(screen.getByText(/Active Organisation Subscription/i)).toBeInTheDocument();
      expect(screen.getByText(/Renew Plan, Upgrade & Add-Ons/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Renew \/ Upgrade Plan/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Browse Add-On Modules/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Remembered User/i)).not.toBeInTheDocument();
  });

  it("binds AuctionOperatorPage to the customer org tournament ID (not hardcoded tournament 1)", async () => {
    const wsUrls: string[] = [];
    class CaptureWS {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: any) => void) | null = null;
      onclose: ((ev: any) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(url: string) {
        wsUrls.push(url);
      }
      send() {}
      close() {}
    }
    vi.stubGlobal("WebSocket", CaptureWS);
    useAuctionStore.getState().disconnect();
    window.localStorage.setItem("cricpulse_token", "org3-tok");

    useAuthStore.setState({
      token: "org3-tok",
      user: {
        id: 33,
        email: "satyam@appleclub.in",
        username: "org3admin",
        full_name: "Org 3 Admin",
        role_name: "org_admin",
        role_display_name: "Organisation Admin",
        permissions: ["*"],
        is_active: true,
        is_verified: true,
        organisation_id: 3,
        organisation_name: "Apple club",
        interface_mode: "simple",
        onboarding_completed: true,
        created_at: new Date().toISOString(),
      },
    });
    useEntitlementStore.setState({
      entitlements: {
        organisation_id: 3,
        organisation_name: "Apple club",
        organisation_status: "active",
        subscription_status: "active",
        is_active: true,
        days_remaining: 30,
        edition: { code: "starter", name: "CricPulse Starter", support_level: "community" },
        active_addons: [],
        enabled_features: ["core_tournament", "auction_engine"],
        limits: {},
        usage: {},
        warnings: [],
      },
    });

    const fetchedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.includes("/api/tournaments")) {
          return new Response(
            JSON.stringify([{ id: 2, name: "kbr-jj", short_name: "KBR", status: "auction_live", auction_settings: {}, categories: [] }]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/auction/2/state")) {
          return new Response(
            JSON.stringify({
              tournament_id: 2,
              tournament_name: "kbr-jj",
              tournament_short_name: "KBR",
              session_id: 2,
              session_name: "Main Auction",
              seq: 1,
              status: "idle",
              current_player: null,
              current_bid: null,
              current_bidder_team: null,
              next_bid_increment: 25000,
              next_bid_amount: 0,
              countdown_remaining: 30,
              countdown_total: 30,
              active_overlay: "live",
              recent_bids: [],
              teams: [],
              queue: [],
              stats: { sold_count: 0, unsold_count: 0, remaining_count: 0, total_spent: 0 },
              settings: { initial_purse: 10000000, min_squad_size: 11, max_squad_size: 18, countdown_seconds: 30, currency_symbol: "₹" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <AuctionOperatorPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(fetchedUrls.some((u) => u.includes("/api/auction/2/state"))).toBe(true);
      expect(wsUrls.some((u) => u.includes("/ws/auction/2"))).toBe(true);
    });
    expect(fetchedUrls.some((u) => u.includes("/api/auction/1/"))).toBe(false);
    expect(wsUrls.some((u) => u.includes("/ws/auction/1"))).toBe(false);
  });

  it("blocks direct URL access to /broadcast without entitlement and redirects logged-in users away from /login", async () => {
    window.localStorage.setItem("cricpulse_token", "org3-tok");
    const orgAdminUser = {
      id: 33,
      email: "satyam@appleclub.in",
      username: "org3admin",
      full_name: "Org 3 Admin",
      role_name: "org_admin",
      role_display_name: "Organisation Admin",
      permissions: ["*"],
      is_active: true,
      is_verified: true,
      organisation_id: 3,
      organisation_name: "Apple club",
      interface_mode: "simple" as const,
      onboarding_completed: true,
      created_at: new Date().toISOString(),
    };
    useAuthStore.setState({ token: "org3-tok", user: orgAdminUser });
    useEntitlementStore.setState({
      entitlements: {
        organisation_id: 3,
        organisation_name: "Apple club",
        organisation_status: "active",
        subscription_status: "active",
        is_active: true,
        days_remaining: 30,
        edition: { code: "bidding_only", name: "Bidding Only", support_level: "community" },
        active_addons: [],
        enabled_features: ["core_tournament", "auction_engine"],
        limits: {},
        usage: {},
        warnings: [],
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/auth/me")) {
          return new Response(JSON.stringify(orgAdminUser), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (url.includes("/api/subscriptions/entitlements")) {
          return new Response(
            JSON.stringify(useEntitlementStore.getState().entitlements),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    // 1. Direct URL navigation to /broadcast without broadcast_studio must be blocked
    const { unmount } = render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={["/broadcast"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Module Not Active in Your Plan/i)).toBeInTheDocument();
      expect(screen.getByText(/broadcast_studio/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Built-In Broadcast/i)).not.toBeInTheDocument();
    unmount();

    // 2. Navigating to /login while already authenticated redirects cleanly to /admin
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={["/login"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await waitFor(() => {
      expect(screen.getByText(/Organisation Command Center/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Sign In to CricPulse Pro/i)).not.toBeInTheDocument();
  });

  it("navigates org_admin to Subscription tab when clicking Plan pill in /admin and deduplicates concurrent 401 refresh", async () => {
    const orgAdminUser = {
      id: 33,
      email: "satyam@appleclub.in",
      username: "org3admin",
      full_name: "Org 3 Admin",
      role_name: "org_admin",
      role_display_name: "Organisation Admin",
      permissions: ["*"],
      is_active: true,
      is_verified: true,
      organisation_id: 3,
      organisation_name: "Apple club",
      interface_mode: "simple" as const,
      onboarding_completed: true,
      created_at: new Date().toISOString(),
    };
    useAuthStore.setState({ token: "tok-old", user: orgAdminUser });
    window.localStorage.setItem("cricpulse_token", "tok-old");
    window.localStorage.setItem("cricpulse_refresh_token", "ref-1");

    let refreshCount = 0;
    let tokVersion = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/auth/refresh")) {
          refreshCount += 1;
          tokVersion = 2;
          return new Response(
            JSON.stringify({ access_token: "tok-new", refresh_token: "ref-2", user: orgAdminUser }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/auth/me")) {
          if (tokVersion === 1) {
            return new Response(JSON.stringify({ detail: "Expired" }), { status: 401, headers: { "Content-Type": "application/json" } });
          }
          return new Response(JSON.stringify(orgAdminUser), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (url.includes("/api/subscriptions/status")) {
          return new Response(
            JSON.stringify({
              has_active_subscription: true,
              entitlements: { is_active: true, edition: { code: "starter", name: "CricPulse Starter" }, days_remaining: 30, subscription_status: "active", organisation_name: "Apple club", active_addons: [] },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      })
    );

    // Parallel 401 requests trigger exactly ONE refresh call instead of triggering reuse revocation
    await Promise.all([apiFetch("/auth/me"), apiFetch("/auth/me"), apiFetch("/auth/me")]);
    expect(refreshCount).toBe(1);
    expect(window.localStorage.getItem("cricpulse_token")).toBe("tok-new");

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <AdminDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Plan: CricPulse Starter \(30d\)/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText(/Plan: CricPulse Starter \(30d\)/i));
    await waitFor(() => {
      expect(screen.getByText(/Active Organisation Subscription/i)).toBeInTheDocument();
    });
  });
});
