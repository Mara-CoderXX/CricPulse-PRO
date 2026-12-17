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
import { ObsOverlayPage } from "@/pages/ObsOverlaysPage";
import { SellerPage } from "@/pages/SellerPage";
import { MatchCenterPage } from "@/pages/MatchCenterPage";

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
  if (user.role_name !== "super_admin" && !roles.includes(user.role_name)) {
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
      {/* Full-screen Display, Standalone Seller Storefront & Transparent Overlays (no main app navbar) */}
      <Route path="/seller" element={<SellerPage />} />
      <Route path="/display/:tournamentId" element={<PublicDisplayPage />} />
      <Route path="/overlay/:tournamentId/intro" element={<ObsOverlayPage mode="intro" />} />
      <Route path="/overlay/:tournamentId/live" element={<ObsOverlayPage mode="live" />} />
      <Route path="/overlay/:tournamentId/sold" element={<ObsOverlayPage mode="sold" />} />
      <Route path="/overlay/:tournamentId/unsold" element={<ObsOverlayPage mode="unsold" />} />
      <Route path="/overlay/:tournamentId/team" element={<ObsOverlayPage mode="team" />} />
      <Route path="/overlay/:tournamentId/team/:teamId" element={<ObsOverlayPage mode="team" />} />
      <Route path="/overlay/:tournamentId/summary" element={<ObsOverlayPage mode="summary" />} />

      {/* Standard Layout Routes */}
      <Route path="/" element={<Layout><LiveHubPage /></Layout>} />
      <Route path="/login" element={<Layout><LoginPage /></Layout>} />
      <Route path="/forgot-password" element={<Layout><ForgotPasswordPage /></Layout>} />
      <Route path="/register/team" element={<Layout><TeamRegisterPage /></Layout>} />
      <Route path="/register/player" element={<Layout><PlayerRegisterPage /></Layout>} />
      <Route path="/matches" element={<Layout><MatchCenterPage /></Layout>} />

      <Route
        path="/admin"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "operator"]}>
              <AdminDashboardPage />
            </ProtectedRoute>
          </Layout>
        }
      />
      <Route
        path="/auction/operator"
        element={
          <Layout>
            <ProtectedRoute roles={["super_admin", "operator"]}>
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
            <ProtectedRoute roles={["super_admin", "operator"]}>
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
