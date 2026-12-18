import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Bell,
  Gavel,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorPlay,
  Palette,
  Radio,
  Shield,
  Trophy,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { THEME_OPTIONS, useThemeStore } from "@/stores/useThemeStore";
import { Button } from "@/components/ui/Primitives";
import { StadiumAtmosphere } from "@/components/StadiumAtmosphere";

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout, hasRole } = useAuthStore();
  const { theme, setTheme } = useThemeStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);

  const { data: notifications = [], refetch } = useQuery({
    queryKey: ["notifications", user?.id],
    queryFn: () => apiFetch<any[]>("/notifications"),
    enabled: !!user,
    refetchInterval: 15000,
  });

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const navItems = [
    { to: "/", label: "Live Hub", icon: Activity, show: true },
    {
      to: "/admin",
      label: user?.role_name === "super_admin" ? "Super Admin" : "Operations HQ",
      icon: LayoutDashboard,
      show: hasRole("super_admin", "operator"),
    },
    {
      to: "/auction/operator",
      label: "Auction Console",
      icon: Gavel,
      show: hasRole("super_admin", "operator"),
    },
    {
      to: "/matches",
      label: "Match Center",
      icon: Trophy,
      show: true,
    },
    {
      to: "/team",
      label: "Team Portal",
      icon: Shield,
      show: hasRole("team", "super_admin"),
    },
    {
      to: "/player",
      label: "Player Portal",
      icon: UserCheck,
      show: hasRole("player"),
    },
    {
      to: "/broadcast",
      label: "Broadcast Studio",
      icon: Radio,
      show: hasRole("super_admin", "operator"),
    },
    {
      to: "/display/1",
      label: "Projector",
      icon: MonitorPlay,
      show: true,
    },
  ].filter((item) => item.show);

  const handleMarkAllRead = async () => {
    await apiFetch("/notifications/read-all", { method: "POST" });
    refetch();
  };

  return (
    <div className="stadium-bg relative min-h-screen flex flex-col">
      <StadiumAtmosphere />
      <header className="theme-header sticky top-0 z-40 backdrop-blur-xl">
        <div className="flex h-16 w-full items-center justify-between px-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-5">
            <Link to="/" className="flex items-center gap-2.5 shrink-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-purple-600 shadow-md">
                <Trophy className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="font-display text-lg font-bold tracking-wider text-theme-primary leading-none">
                  SATUU BIDDER <span className="text-sky-500">PRO</span>
                </div>
                <div className="text-[10px] uppercase tracking-[0.2em] text-theme-muted">
                  Auction &amp; Broadcast
                </div>
              </div>
            </Link>

            <nav className="hidden xl:flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  item.to === "/"
                    ? location.pathname === "/"
                    : location.pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold uppercase tracking-wider transition-colors",
                      active
                        ? "bg-sky-500/15 text-sky-600 dark:text-cyan-300 border border-sky-500/35"
                        : "text-theme-secondary hover:bg-sky-500/10 hover:text-theme-primary"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Live Theme Switcher */}
            <div className="relative">
              <button
                onClick={() => setThemeOpen((v) => !v)}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2.5 text-xs font-semibold text-theme-secondary hover:border-sky-500/50 hover:text-theme-primary"
                title="Switch UI Theme"
              >
                <Palette className="h-4 w-4 text-sky-500" />
                <span className="hidden md:inline">
                  {THEME_OPTIONS.find((t) => t.id === theme)?.label}
                </span>
              </button>

              {themeOpen && (
                <div className="broadcast-card absolute right-0 mt-2 w-48 rounded-xl p-2 shadow-2xl z-50">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-theme-muted">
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
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                        theme === opt.id
                          ? "bg-sky-500/15 text-sky-500 font-bold"
                          : "text-theme-primary hover:bg-sky-500/10"
                      )}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-slate-400/50"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!user ? (
              <div className="flex items-center gap-2">
                <Link to="/register/team" className="hidden sm:block">
                  <Button variant="outline" size="sm">
                    <Users className="h-3.5 w-3.5" /> Register Team
                  </Button>
                </Link>
                <Link to="/register/player" className="hidden sm:block">
                  <Button variant="outline" size="sm">
                    Register Player
                  </Button>
                </Link>
                <Link to="/login">
                  <Button variant="primary" size="sm">
                    Sign In
                  </Button>
                </Link>
              </div>
            ) : (
              <>
                <div className="relative">
                  <button
                    onClick={() => setNotifOpen((v) => !v)}
                    className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] text-theme-secondary hover:border-sky-500/50 hover:text-theme-primary"
                    aria-label="Notifications"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-slate-950">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <div className="broadcast-card absolute right-0 mt-2 w-80 rounded-xl p-3 shadow-2xl z-50">
                      <div className="mb-2 flex items-center justify-between border-b border-[var(--border-color)] pb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-theme-primary">
                          Notifications
                        </span>
                        {unreadCount > 0 && (
                          <button
                            onClick={handleMarkAllRead}
                            className="text-[11px] text-sky-500 hover:underline"
                          >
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
                                  : "border-sky-500/40 bg-sky-500/10 text-theme-primary"
                              )}
                            >
                              <div className="font-semibold">{n.title}</div>
                              <div className="mt-0.5 text-[11px] opacity-85">{n.message}</div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="hidden sm:flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-1.5">
                  <div className="text-right">
                    <div className="text-xs font-semibold text-theme-primary leading-tight">{user.full_name}</div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-500">
                      {user.role_display_name}
                    </div>
                  </div>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    await logout();
                    navigate("/login");
                  }}
                  title="Logout"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </>
            )}

            <button
              className="xl:hidden rounded-lg border border-[var(--border-color)] p-2 text-theme-secondary"
              onClick={() => setMobileMenu((v) => !v)}
            >
              {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenu && (
          <div className="border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3 xl:hidden space-y-1">
            {navItems.map((item) => {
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
          </div>
        )}
      </header>

      <main className="w-full flex-1 px-3 py-5 sm:px-6 lg:px-8 flex flex-col">{children}</main>
    </div>
  );
}
