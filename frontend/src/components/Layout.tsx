import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Bell,
  Gavel,
  LayoutDashboard,
  LogOut,
  MonitorPlay,
  Radio,
  Shield,
  Trophy,
  UserCheck,
  Users,
  Menu,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { Button } from "@/components/ui/Primitives";

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout, hasRole } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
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
      label: "Admin HQ",
      icon: LayoutDashboard,
      show: hasRole("super_admin", "tournament_admin", "registration_manager"),
    },
    {
      to: "/auction/operator",
      label: "Auction Console",
      icon: Gavel,
      show: hasRole("super_admin", "tournament_admin", "auctioneer", "auction_operator"),
    },
    {
      to: "/team",
      label: "Team Portal",
      icon: Shield,
      show: hasRole("team_owner", "team_bidder", "super_admin"),
    },
    {
      to: "/player",
      label: "Player Portal",
      icon: UserCheck,
      show: hasRole("player"),
    },
    {
      to: "/broadcast",
      label: "Broadcast / OBS",
      icon: Radio,
      show: hasRole("super_admin", "tournament_admin", "broadcast_operator", "auction_operator"),
    },
    {
      to: "/display/1",
      label: "Projector Display",
      icon: MonitorPlay,
      show: true,
    },
  ].filter((item) => item.show);

  const handleMarkAllRead = async () => {
    await apiFetch("/notifications/read-all", { method: "POST" });
    refetch();
  };

  return (
    <div className="stadium-bg min-h-screen flex flex-col text-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#040712]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-purple-600 shadow-glow-blue">
                <Trophy className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="font-display text-lg font-bold tracking-wider text-white leading-none">
                  CRICPULSE <span className="text-cyan-400">PRO</span>
                </div>
                <div className="text-[10px] uppercase tracking-[0.2em] text-slate-400">
                  Auction &amp; Broadcast
                </div>
              </div>
            </Link>

            <nav className="hidden lg:flex items-center gap-1">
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
                      "flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold uppercase tracking-wider transition-colors",
                      active
                        ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                        : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {!user ? (
              <div className="flex items-center gap-2">
                <Link to="/register/team">
                  <Button variant="outline" size="sm">
                    <Users className="h-3.5 w-3.5" /> Register Team
                  </Button>
                </Link>
                <Link to="/register/player">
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
                    className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/70 text-slate-300 hover:border-cyan-500/40 hover:text-white"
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
                    <div className="broadcast-card absolute right-0 mt-2 w-80 rounded-xl p-3 shadow-2xl">
                      <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                          Notifications
                        </span>
                        {unreadCount > 0 && (
                          <button
                            onClick={handleMarkAllRead}
                            className="text-[11px] text-cyan-400 hover:underline"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>
                      <div className="max-h-64 space-y-2 overflow-y-auto">
                        {notifications.length === 0 ? (
                          <p className="py-4 text-center text-xs text-slate-400">No notifications yet</p>
                        ) : (
                          notifications.map((n) => (
                            <div
                              key={n.id}
                              className={cn(
                                "rounded-lg border p-2.5 text-xs",
                                n.is_read
                                  ? "border-slate-800/70 bg-slate-900/40 text-slate-400"
                                  : "border-cyan-500/30 bg-cyan-500/10 text-slate-100"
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

                <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-1.5">
                  <div className="text-right">
                    <div className="text-xs font-semibold text-white leading-tight">{user.full_name}</div>
                    <div className="text-[10px] uppercase tracking-wider text-cyan-400">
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
              className="lg:hidden rounded-lg border border-slate-800 p-2 text-slate-300"
              onClick={() => setMobileMenu((v) => !v)}
            >
              {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenu && (
          <div className="border-t border-slate-800 bg-slate-950/95 px-4 py-3 lg:hidden space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenu(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                >
                  <Icon className="h-4 w-4 text-cyan-400" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
