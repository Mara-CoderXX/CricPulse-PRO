import React, { useEffect } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import "@/stores/useThemeStore";
import { Layout } from "@/components/Layout";
import { ToastContainer } from "@/components/BroadcastCards";
import { Button, Card } from "@/components/ui/Primitives";
import { LiveHubPage } from "@/pages/LiveHubPage";
import { ForgotPasswordPage, LoginPage } from "@/pages/AuthPages";
import { TeamRegisterPage } from "@/pages/TeamRegisterPage";
import { PlayerRegisterPage } from "@/pages/PlayerRegisterPage";
import { AdminDashboardPage } from "@/pages/AdminDashboardPage";
import { TeamDashboardPage } from "@/pages/TeamDashboardPage";
import { PlayerDashboardPage } from "@/pages/PlayerDashboardPage";
import { AuctionOperatorPage } from "@/pages/AuctionOperatorPage";
import { PublicDisplayPage } from "@/pages/PublicDisplayPage";
import { BroadcastControlPage } from "@/pages/BroadcastControlPage";
import { MatchObsOverlayPage, ObsOverlayPage } from "@/pages/ObsOverlaysPage";
import { MatchCenterPage } from "@/pages/MatchCenterPage";
import { SellerPortalPage } from "@/pages/SellerPortalPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { OnboardingPage } from "@/pages/OnboardingPage";
import { PublicTournamentPage } from "@/pages/PublicTournamentPage";
import { AnalyticsPage } from "@/pages/AnalyticsPage";
import { SponsorshipFinancePage } from "@/pages/SponsorshipFinancePage";
import { PlayerRegistrationDeskPage } from "@/pages/PlayerRegistrationDeskPage";
import { TeamRegistrationDeskPage } from "@/pages/TeamRegistrationDeskPage";
import { BuyersPage } from "@/pages/BuyersPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function defaultRouteForRole(role: string): string {
  if (role === "super_admin" || role === "org_admin") return "/admin";
  if (role === "operator" || role === "auction_operator" || role === "auctioneer") return "/auction/operator";
  if (role === "registration_manager") return "/bidding/players";
  if (role === "scorer") return "/matches";
  if (role === "broadcast_operator") return "/broadcast";
  if (role === "team") return "/team";
  if (role === "player") return "/player";
  return "/";
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, token } = useAuthStore();
  if (token && user) {
    return <Navigate to={defaultRouteForRole(user.role_name)} replace />;
  }
  return <>{children}</>;
}

function ProtectedRoute({
  roles,
  requiredFeatures,
  anyOfFeatures,
  children,
}: {
  roles: string[];
  requiredFeatures?: string[];
  anyOfFeatures?: string[];
  children: React.ReactNode;
}) {
  const { user, token } = useAuthStore();
  const { entitlements, fetchEntitlements, isLoading: entLoading } = useEntitlementStore();
  const needsEntitlementCheck = Boolean(requiredFeatures?.length || anyOfFeatures?.length);

  useEffect(() => {
    if (token && user && needsEntitlementCheck && !entitlements && !entLoading) {
      fetchEntitlements();
    }
  }, [token, user, needsEntitlementCheck, entitlements, entLoading, fetchEntitlements]);

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role_name !== "super_admin" && user.role_name !== "org_admin" && !roles.includes(user.role_name)) {
    return <Navigate to="/" replace />;
  }
  if (needsEntitlementCheck) {
    if (!entitlements) {
      return (
        <div className="mx-auto max-w-md py-12 text-center text-xs text-theme-muted">
          Verifying workspace entitlements...
        </div>
      );
    }
    const enabled = new Set(entitlements.enabled_features || []);
    const allOk = !requiredFeatures || requiredFeatures.every((f) => enabled.has(f));
    const anyOk = !anyOfFeatures || anyOfFeatures.some((f) => enabled.has(f));
    if (!allOk || !anyOk) {
      const missingList = [...(requiredFeatures || []), ...(anyOfFeatures || [])].filter((f) => !enabled.has(f));
      const isOrgAdmin = user.role_name === "super_admin" || user.role_name === "org_admin";
      return (
        <Card className="mx-auto my-8 max-w-lg p-8 text-center space-y-4">
          <Lock className="h-9 w-9 mx-auto text-amber-500" />
          <h1 className="font-display text-2xl font-bold uppercase text-theme-primary">
            Module Not Active in Your Plan
          </h1>
          <p className="text-xs text-theme-muted">
            This route requires module access ({missingList.join(", ") || "module upgrade"}), which is not enabled in your organisation&apos;s current edition or add-ons.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {isOrgAdmin && (
              <Link to="/settings?tab=billing">
                <Button variant="gold" size="sm">View Plans &amp; Add-Ons</Button>
              </Link>
            )}
            <Link to="/">
              <Button variant="outline" size="sm">Return to Live Hub</Button>
            </Link>
          </div>
        </Card>
      );
    }
  }
  return <>{children}</>;
}

export function AppRoutes() {
  const { fetchMe } = useAuthStore();

  useEffect(() => {
    fetchMe();
  }, [fetchMe]);

  return (
    <Routes>
      {/* Full-screen Display & Transparent Overlays (no main app navbar) */}
      <Route path="/display/:tournamentId" element={<PublicDisplayPage />} />
      <Route path="/overlay/:tournamentId/intro" element={<ObsOverlayPage mode="intro" />} />
      <Route path="/overlay/:tournamentId/live" element={<ObsOverlayPage mode="live" />} />
      <Route path="/overlay/:tournamentId/sold" element={<ObsOverlayPage mode="sold" />} />
      <Route path="/overlay/:tournamentId/unsold" element={<ObsOverlayPage mode="unsold" />} />
      <Route path="/overlay/:tournamentId/team" element={<ObsOverlayPage mode="team" />} />
      <Route path="/overlay/:tournamentId/team/:teamId" element={<ObsOverlayPage mode="team" />} />
      <Route path="/overlay/:tournamentId/summary" element={<ObsOverlayPage mode="summary" />} />
      <Route path="/overlay/match/:matchId" element={<MatchObsOverlayPage forcedScene="auto" />} />
      <Route path="/overlay/match/:matchId/live" element={<MatchObsOverlayPage forcedScene="score_bug" />} />
      <Route path="/overlay/match/:matchId/between-overs" element={<MatchObsOverlayPage forcedScene="between_overs" />} />
      <Route path="/overlay/match/:matchId/scorecard" element={<MatchObsOverlayPage forcedScene="scorecard" />} />

      {/* Isolated Seller Control Centre (independent layout & seller auth) */}
      <Route path="/seller" element={<SellerPortalPage />} />

      {/* Standard Layout Routes */}
      <Route path="/" element={<Layout><LiveHubPage /></Layout>} />
      <Route path="/buyers" element={<Layout><BuyersPage /></Layout>} />
      <Route path="/login" element={<PublicOnlyRoute><Layout><LoginPage /></Layout></PublicOnlyRoute>} />
      <Route path="/forgot-password" element={<PublicOnlyRoute><Layout><ForgotPasswordPage /></Layout></PublicOnlyRoute>} />
      <Route path="/register/team" element={<Layout><TeamRegisterPage /></Layout>} />
      <Route path="/register/player" element={<Layout><PlayerRegisterPage /></Layout>} />
      <Route
        path="/bidding/players"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "org_admin", "tournament_admin", "auctioneer", "auction_operator", "registration_manager", "operator"]}
              requiredFeatures={["auction_engine", "player_registration"]}
            >
              <PlayerRegistrationDeskPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/bidding/teams"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "org_admin", "tournament_admin", "auctioneer", "auction_operator", "registration_manager", "operator"]}
              requiredFeatures={["auction_engine"]}
            >
              <TeamRegistrationDeskPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/matches"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "org_admin", "tournament_admin", "operator", "scorer", "team", "player", "viewer"]}
              requiredFeatures={["live_scoring"]}
            >
              <MatchCenterPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route path="/tournament/:tournamentId" element={<Layout><PublicTournamentPage /></Layout>} />
      <Route
        path="/settings"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "operator", "auctioneer", "auction_operator", "registration_manager", "scorer", "broadcast_operator", "team", "player", "viewer"]}>
              <SettingsPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/onboarding"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "operator"]}>
              <OnboardingPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/analytics"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "org_admin", "tournament_admin", "operator", "team", "player", "viewer"]}
              requiredFeatures={["player_analytics"]}
            >
              <AnalyticsPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/operations"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "org_admin", "tournament_admin", "operator"]}
              anyOfFeatures={["sponsor_manager", "financial_suite"]}
            >
              <SponsorshipFinancePage />
            </ProtectedRoute>
          </Layout>
        }
      />

      <Route
        path="/admin"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "operator"]}>
              <AdminDashboardPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/auction/operator"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "org_admin", "tournament_admin", "auctioneer", "auction_operator", "operator"]}
              requiredFeatures={["auction_engine"]}
            >
              <AuctionOperatorPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/team"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "team"]}
              anyOfFeatures={["auction_engine", "live_scoring"]}
            >
              <TeamDashboardPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/player"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "player"]}>
              <PlayerDashboardPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/broadcast"
        element={
          <Layout>
            <ProtectedRoute
              roles={["super_admin", "org_admin", "broadcast_operator", "operator"]}
              requiredFeatures={["broadcast_studio"]}
            >
              <BroadcastControlPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
        <ToastContainer />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
