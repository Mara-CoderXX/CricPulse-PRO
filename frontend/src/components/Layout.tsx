import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Briefcase,
  ChevronDown,
  Gavel,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorPlay,
  Palette,
  Radio,
  Rocket,
  Settings,
  Shield,
  Sliders,
  Trophy,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useActiveTournament } from "@/lib/useActiveTournament";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { THEME_OPTIONS, useThemeStore } from "@/stores/useThemeStore";
import { Button } from "@/components/ui/Primitives";
import { StadiumAtmosphere } from "@/components/StadiumAtmosphere";
import type { InterfaceMode } from "@/types";

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout, hasRole, hasPermission } = useAuthStore();
  const { entitlements, interfaceMode, fetchEntitlements, setInterfaceMode, hasFeature, clear: clearEntitlements } =
    useEntitlementStore();
  const { theme, setTheme } = useThemeStore();
  const location = useLocation();
  const navigate = useNavigate();

  const [notifOpen, setNotifOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    if (user) {
      fetchEntitlements();
    }
  }, [user?.id, fetchEntitlements]);

  useEffect(() => {
    setNotifOpen(false);
    setThemeOpen(false);
    setModeOpen(false);
    setAccountOpen(false);
    setMobileMenu(false);
  }, [location.pathname]);

  const { data: notifications = [], refetch } = useQuery({
    queryKey: ["notifications", user?.id],
    queryFn: () => apiFetch<any[]>("/notifications"),
    enabled: !!user,
    refetchInterval: 15000,
  });

  const { tournamentId: activeTournamentId } = useActiveTournament(!!user);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const isAdminOrOp = hasRole("super_admin", "org_admin", "tournament_admin", "operator");
  const isBiddingStaff = hasRole(
    "super_admin",
    "org_admin",
    "tournament_admin",
    "auctioneer",
    "auction_operator",
    "registration_manager",
    "operator"
  );
  const canControlBroadcast =
    !!user &&
    (user.role_name === "broadcast_operator" ||
      user.role_name === "super_admin" ||
      user.role_name === "org_admin" ||
      hasPermission("broadcast.control"));

  const biddingEntitled = hasFeature("auction_engine");
  const matchEntitled = hasFeature("live_scoring");
  const broadcastEntitled = hasFeature("broadcast_studio");

  const inBiddingWorkspace =
    location.pathname.startsWith("/auction") || location.pathname.startsWith("/bidding");
  const inMatchWorkspace =
    location.pathname.startsWith("/matches") || location.pathname.startsWith("/analytics");
  const inManageWorkspace =
    location.pathname.startsWith("/admin") ||
    location.pathname.startsWith("/operations") ||
    location.pathname.startsWith("/settings") ||
    location.pathname.startsWith("/onboarding");

  // Clean primary workspace navigation (max 5-6 concise groups, zero horizontal cramping)
  const primaryWorkspaces = [
    {
      to: "/",
      label: interfaceMode === "simple" ? "Overview" : "Live Hub",
      icon: Activity,
      active: location.pathname === "/",
      show: true,
    },
    {
      to: "/buyers",
      label: "Explore & Demo",
      icon: Rocket,
      active: location.pathname.startsWith("/buyers"),
      show: !user,
    },
    {
      to: "/auction/operator",
      label: interfaceMode === "simple" ? "Bidding" : "Bidding Studio",
      icon: Gavel,
      active: inBiddingWorkspace,
      show: isBiddingStaff && biddingEntitled,
    },
    {
      to: "/matches",
      label: interfaceMode === "simple" ? "Matches" : "Match Centre",
      icon: Trophy,
      active: inMatchWorkspace,
      show: matchEntitled && user?.role_name !== "team",
    },
    {
      to: "/broadcast",
      label: "Broadcast Studio",
      icon: Radio,
      active: location.pathname.startsWith("/broadcast"),
      show: canControlBroadcast && broadcastEntitled,
    },
    {
      to: "/team",
      label: "Team Portal",
      icon: Shield,
      active: location.pathname.startsWith("/team"),
      show: user?.role_name === "team" && (biddingEntitled || matchEntitled),
    },
    {
      to: "/player",
      label: "Player Portal",
      icon: UserCheck,
      active: location.pathname.startsWith("/player"),
      show: user?.role_name === "player",
    },
    {
      to: "/admin",
      label: interfaceMode === "simple" ? "Setup" : "Manage",
      icon: LayoutDashboard,
      active: inManageWorkspace,
      show: isAdminOrOp,
    },
  ].filter((item) => item.show);

  // Strictly isolated contextual sub-navigation inside the active workspace
  const subNavItems = inBiddingWorkspace
    ? [
        { to: "/auction/operator", label: "Auction Console", icon: Gavel, show: isBiddingStaff && biddingEntitled },
        {
          to: "/bidding/players",
          label: "Player QR Desk",
          icon: Users,
          show: isBiddingStaff && biddingEntitled && hasFeature("player_registration"),
        },
        { to: "/bidding/teams", label: "Team & Pass Desk", icon: Shield, show: isBiddingStaff && biddingEntitled },
        {
          to: activeTournamentId ? `/display/${activeTournamentId}` : "/admin",
          label: "Projector",
          icon: MonitorPlay,
          show: canControlBroadcast && (broadcastEntitled || biddingEntitled) && !!activeTournamentId,
        },
      ].filter((x) => x.show)
    : inMatchWorkspace
    ? [
        { to: "/matches", label: "Live Scorer & Fixtures", icon: Trophy, show: matchEntitled },
        {
          to: "/analytics",
          label: "Player Analytics",
          icon: BarChart3,
          show: !!user && interfaceMode !== "simple" && matchEntitled && hasFeature("player_analytics"),
        },
        {
          to: "/broadcast?context=match",
          label: "Match Broadcast",
          icon: Radio,
          show: canControlBroadcast && broadcastEntitled,
        },
      ].filter((x) => x.show)
    : inManageWorkspace
    ? [
        { to: "/admin", label: "Tournament Setup", icon: LayoutDashboard, show: isAdminOrOp },
        {
          to: "/operations",
          label: "Sponsors & Finance",
          icon: Briefcase,
          show:
            isAdminOrOp &&
            interfaceMode === "professional" &&
            (hasFeature("sponsor_manager") || hasFeature("financial_suite")),
        },
        { to: "/settings", label: isAdminOrOp ? "Settings & Snapshots" : "My Profile & Password", icon: Settings, show: !!user },
        { to: "/onboarding", label: "Setup Wizard", icon: Rocket, show: isAdminOrOp },
      ].filter((x) => x.show)
    : [];

  const handleMarkAllRead = async () => {
    await apiFetch("/notifications/read-all", { method: "POST" });
    refetch();
  };

  return (
    <div className="stadium-bg relative min-h-screen flex flex-col overflow-x-clip">
      <StadiumAtmosphere />

      {/* Primary Top Bar (zoom-safe min-height & non-crowded workspace links) */}
      <header className="theme-header sticky top-0 z-40">
        <div className="mx-auto flex min-h-14 w-full max-w-[1440px] flex-wrap lg:flex-nowrap items-center justify-between gap-2 px-3 py-2 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <Link to="/" className="flex items-center gap-2 min-w-0 shrink-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-white shadow-sm">
                <Trophy className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="font-display text-lg font-bold tracking-wide text-theme-primary leading-none whitespace-nowrap">
                  Cric<span className="text-sky-500">Pulse</span>
                </div>
                <div className="hidden xl:block text-xs text-theme-muted truncate max-w-[150px]">
                  {user?.organisation_name || "Tournament Platform"}
                </div>
              </div>
            </Link>

            <nav aria-label="Main workspaces" className="hidden lg:flex items-center gap-1">
              {primaryWorkspaces.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                      item.active
                        ? "bg-sky-500/12 text-sky-600 dark:text-sky-300 border border-sky-500/30"
                        : "text-theme-secondary hover:bg-sky-500/8 hover:text-theme-primary"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Compact Utility Cluster */}
          <div className="flex items-center gap-2 shrink-0">
            {user && (
              <div className="relative">
                <button
                  onClick={() => {
                    setModeOpen((v) => !v);
                    setThemeOpen(false);
                    setAccountOpen(false);
                  }}
                  className="flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2.5 text-xs font-medium text-theme-secondary hover:border-sky-500/45 hover:text-theme-primary"
                  title="Switch Interface Mode"
                >
                  <Sliders className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  <span className="hidden xl:inline capitalize">{interfaceMode} Mode</span>
                </button>
                {modeOpen && (
                  <div className="broadcast-card absolute right-0 mt-2 w-64 rounded-xl p-2 shadow-xl z-50">
                    <div className="px-2.5 py-1.5 text-xs font-semibold text-theme-muted border-b border-[var(--border-color)] mb-1">
                      Interface Experience
                    </div>
                    {(
                      [
                        { id: "simple", label: "Simple Mode", desc: "Guided essentials for local tournaments" },
                        { id: "advanced", label: "Advanced Mode", desc: "Detailed rules, stats & reports" },
                        { id: "professional", label: "Professional Mode", desc: "Broadcast, finance & full controls" },
                      ] as Array<{ id: InterfaceMode; label: string; desc: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={async () => {
                          await setInterfaceMode(m.id);
                          setModeOpen(false);
                        }}
                        className={cn(
                          "w-full text-left rounded-lg px-2.5 py-2 transition-colors",
                          interfaceMode === m.id
                            ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300"
                            : "text-theme-primary hover:bg-sky-500/8"
                        )}
                      >
                        <div className="text-xs font-semibold">{m.label}</div>
                        <div className="text-xs text-theme-muted">{m.desc}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Theme Switcher */}
            <div className="relative">
              <button
                onClick={() => {
                  setThemeOpen((v) => !v);
                  setModeOpen(false);
                  setAccountOpen(false);
                }}
                className="flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2.5 text-xs font-medium text-theme-secondary hover:border-sky-500/45 hover:text-theme-primary"
                title="Switch UI Theme"
              >
                <Palette className="h-4 w-4 text-sky-500 shrink-0" />
                <span className="hidden xl:inline">
                  {THEME_OPTIONS.find((t) => t.id === theme)?.label}
                </span>
              </button>

              {themeOpen && (
                <div className="broadcast-card absolute right-0 mt-2 w-48 rounded-xl p-2 shadow-xl z-50">
                  <div className="px-2 py-1 text-xs font-semibold text-theme-muted">
                    Select Theme
                  </div>
                  {THEME_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => {
                        setTheme(opt.id);
                        setThemeOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                        theme === opt.id
                          ? "bg-sky-500/12 text-sky-600 dark:text-sky-300 font-semibold"
                          : "text-theme-primary hover:bg-sky-500/8"
                      )}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-slate-400/50 shrink-0"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!user ? (
              <div className="flex items-center gap-2 shrink-0">
                <Link to="/buyers" className="hidden sm:block">
                  <Button variant="outline" size="sm" className="whitespace-nowrap">
                    <Rocket className="h-3.5 w-3.5" /> Interactive Demo
                  </Button>
                </Link>
                <Link to="/login" className="shrink-0">
                  <Button variant="primary" size="sm" className="whitespace-nowrap">
                    Sign In
                  </Button>
                </Link>
              </div>
            ) : (
              <>
                {/* Notifications */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setNotifOpen((v) => !v);
                      setAccountOpen(false);
                    }}
                    className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] text-theme-secondary hover:border-sky-500/45 hover:text-theme-primary"
                    aria-label="Notifications"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-slate-950">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <div className="broadcast-card absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl p-3 shadow-xl z-50">
                      <div className="mb-2 flex items-center justify-between border-b border-[var(--border-color)] pb-2">
                        <span className="text-xs font-semibold text-theme-primary">Notifications</span>
                        {unreadCount > 0 && (
                          <button onClick={handleMarkAllRead} className="text-xs text-sky-500 hover:underline">
                            Mark all read
                          </button>
                        )}
                      </div>
                      <div className="max-h-64 space-y-2 overflow-y-auto">
                        {notifications.length === 0 ? (
                          <p className="py-4 text-center text-xs text-theme-muted">No notifications yet</p>
                        ) : (
                          notifications.map((n) => (
                            <div
                              key={n.id}
                              className={cn(
                                "rounded-lg border p-2.5 text-xs",
                                n.is_read
                                  ? "border-[var(--border-color)] bg-[var(--bg-surface-2)] text-theme-muted"
                                  : "border-sky-500/35 bg-sky-500/10 text-theme-primary"
                              )}
                            >
                              <div className="font-semibold">{n.title}</div>
                              <div className="mt-0.5 opacity-90">{n.message}</div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Organized Account Dropdown (houses Settings, Public Page, Logout cleanly) */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen((v) => !v);
                      setModeOpen(false);
                      setThemeOpen(false);
                    }}
                    className="flex min-h-9 items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-left hover:border-sky-500/45"
                  >
                    <div className="hidden sm:block">
                      <div className="text-xs font-semibold text-theme-primary leading-tight max-w-[120px] truncate">
                        {user.full_name}
                      </div>
                      <div className="text-[11px] font-medium text-sky-600 dark:text-sky-400 leading-tight">
                        {user.role_display_name}
                      </div>
                    </div>
                    <span className="sm:hidden text-xs font-semibold text-theme-primary">Account</span>
                    <ChevronDown className="h-3.5 w-3.5 text-theme-muted shrink-0" />
                  </button>

                  {accountOpen && (
                    <div className="broadcast-card absolute right-0 mt-2 w-56 rounded-xl p-1.5 shadow-xl z-50 text-xs space-y-0.5">
                      <div className="px-2.5 py-2 border-b border-[var(--border-color)] mb-1">
                        <div className="font-semibold text-theme-primary truncate">{user.full_name}</div>
                        <div className="text-theme-muted truncate">{user.role_display_name}</div>
                      </div>
                      <Link
                        to="/settings"
                        className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-theme-primary hover:bg-sky-500/10"
                      >
                        <Settings className="h-3.5 w-3.5 text-sky-500" /> {isAdminOrOp ? "Settings & Snapshots" : "My Profile & Password"}
                      </Link>
                      {activeTournamentId && (
                        <Link
                          to={`/tournament/${activeTournamentId}`}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-theme-primary hover:bg-sky-500/10"
                        >
                          <Globe className="h-3.5 w-3.5 text-emerald-500" /> Public Tournament Page
                        </Link>
                      )}
                      {canControlBroadcast && (broadcastEntitled || biddingEntitled) && activeTournamentId && (
                        <Link
                          to={`/display/${activeTournamentId}`}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-theme-primary hover:bg-sky-500/10"
                        >
                          <MonitorPlay className="h-3.5 w-3.5 text-amber-500" /> Projector Display
                        </Link>
                      )}
                      {isAdminOrOp && (
                        <>
                          <Link
                            to="/team"
                            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-theme-primary hover:bg-sky-500/10"
                          >
                            <Shield className="h-3.5 w-3.5 text-sky-500" /> Team Portal
                          </Link>
                          <Link
                            to="/player"
                            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-theme-primary hover:bg-sky-500/10"
                          >
                            <UserCheck className="h-3.5 w-3.5 text-emerald-500" /> Player Portal
                          </Link>
                          <Link
                            to="/onboarding"
                            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-theme-primary hover:bg-sky-500/10"
                          >
                            <Rocket className="h-3.5 w-3.5 text-indigo-500" /> Setup Wizard
                          </Link>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await logout();
                          clearEntitlements();
                          navigate("/login");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 border-t border-[var(--border-color)] mt-1 pt-2"
                      >
                        <LogOut className="h-3.5 w-3.5" /> Sign Out
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            <button
              className="lg:hidden rounded-lg border border-[var(--border-color)] p-2 text-theme-secondary"
              onClick={() => setMobileMenu((v) => !v)}
              aria-label="Toggle Navigation Menu"
            >
              {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Workspace Secondary Sub-Bar (strictly scoped to active module!) */}
        {user && subNavItems.length > 0 && (
          <div className="border-t border-[var(--border-color)] bg-[var(--bg-surface-2)]">
            <nav
              aria-label="Workspace tools"
              className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center gap-1.5 px-3 py-1.5 sm:px-6 lg:px-8"
            >
              {subNavItems.map((sub) => {
                const Icon = sub.icon;
                const active = location.pathname === sub.to;
                return (
                  <Link
                    key={sub.to}
                    to={sub.to}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                      active
                        ? "bg-[var(--bg-surface)] text-sky-600 dark:text-sky-300 border border-[var(--border-color)] shadow-sm"
                        : "text-theme-secondary hover:text-theme-primary"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {sub.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        )}

        {/* Mobile Organized Navigation Drawer */}
        {mobileMenu && (
          <div className="border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3 lg:hidden space-y-2 max-h-[80vh] overflow-y-auto">
            {primaryWorkspaces.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenu(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-theme-primary hover:bg-sky-500/10"
                >
                  <Icon className="h-4 w-4 text-sky-500" />
                  {item.label}
                </Link>
              );
            })}
            {user && isBiddingStaff && biddingEntitled && (
              <div className="border-t border-[var(--border-color)] pt-2 space-y-1">
                <div className="px-3 text-xs font-semibold text-theme-muted">Bidding Desk Tools</div>
                {hasFeature("player_registration") && (
                  <Link to="/bidding/players" className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-theme-secondary hover:bg-sky-500/10">
                    <Users className="h-4 w-4 text-sky-500" /> Player QR Desk
                  </Link>
                )}
                <Link to="/bidding/teams" className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-theme-secondary hover:bg-sky-500/10">
                  <Shield className="h-4 w-4 text-sky-500" /> Team &amp; Pass Desk
                </Link>
              </div>
            )}
            {user && user.role_name !== "team" && matchEntitled && interfaceMode !== "simple" && hasFeature("player_analytics") && (
              <Link to="/analytics" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-theme-secondary hover:bg-sky-500/10">
                <BarChart3 className="h-4 w-4 text-emerald-500" /> Player Analytics
              </Link>
            )}
            {user && (
              <Link to="/settings" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-theme-secondary hover:bg-sky-500/10">
                <Settings className="h-4 w-4 text-sky-500" /> {isAdminOrOp ? "Settings & Snapshots" : "My Profile & Password"}
              </Link>
            )}
          </div>
        )}
      </header>

      {/* Onboarding & Usage Advisories */}
      {user && (interfaceMode !== "simple" || user.onboarding_completed === false || (entitlements?.warnings?.length ?? 0) > 0) && (
        <div className="border-b border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-2 text-xs">
          <div className="mx-auto flex flex-wrap items-center justify-between gap-2 max-w-[1440px]">
            <div className="flex flex-wrap items-center gap-3">
              {user.onboarding_completed === false && isAdminOrOp && !location.pathname.startsWith("/onboarding") && (
                <Link
                  to="/onboarding"
                  className="inline-flex items-center gap-1.5 rounded-md bg-sky-500/12 px-2.5 py-1 font-medium text-sky-600 dark:text-sky-300 border border-sky-500/30 hover:bg-sky-500/20"
                >
                  <Rocket className="h-3.5 w-3.5" /> Resume Guided Tournament Setup Wizard
                </Link>
              )}
              {entitlements?.warnings?.map((w) => (
                <Link
                  key={w.metric}
                  to="/settings"
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/12 px-2.5 py-1 font-medium text-amber-700 dark:text-amber-300 border border-amber-500/30"
                >
                  <AlertTriangle className="h-3.5 w-3.5" /> {w.message} ({w.current}/{w.limit})
                </Link>
              ))}
            </div>
            {interfaceMode !== "simple" && (
              <button
                onClick={() => setInterfaceMode("simple")}
                className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Return to Simple Mode
              </button>
            )}
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-5 sm:px-6 lg:px-8 flex flex-col">
        {children}
      </main>
    </div>
  );
}
