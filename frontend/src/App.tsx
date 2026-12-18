import React, { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/useAuthStore";
import "@/stores/useThemeStore";
import { Layout } from "@/components/Layout";
import { ToastContainer } from "@/components/BroadcastCards";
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

function ProtectedRoute({
  roles,
  children,
}: {
  roles: string[];
  children: React.ReactNode;
}) {
  const { user, token } = useAuthStore();
  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role_name !== "super_admin" && user.role_name !== "org_admin" && !roles.includes(user.role_name)) {
    return <Navigate to="/" replace />;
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
      <Route path="/login" element={<Layout><LoginPage /></Layout>} />
      <Route path="/forgot-password" element={<Layout><ForgotPasswordPage /></Layout>} />
      <Route path="/register/team" element={<Layout><TeamRegisterPage /></Layout>} />
      <Route path="/register/player" element={<Layout><PlayerRegisterPage /></Layout>} />
      <Route
        path="/bidding/players"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "auctioneer", "auction_operator", "registration_manager", "operator"]}>
              <PlayerRegistrationDeskPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/bidding/teams"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "auctioneer", "auction_operator", "registration_manager", "operator"]}>
              <TeamRegistrationDeskPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route path="/matches" element={<Layout><MatchCenterPage /></Layout>} />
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
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "operator", "team", "player", "viewer"]}>
              <AnalyticsPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/operations"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "operator"]}>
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
            <ProtectedRoute roles={["super_admin", "org_admin", "tournament_admin", "auctioneer", "auction_operator", "operator"]}>
              <AuctionOperatorPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/team"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "team"]}>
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
            <ProtectedRoute roles={["super_admin", "org_admin", "broadcast_operator", "operator"]}>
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
