import React, { useState } from "react";
import {
  Activity,
  Archive,
  Bell,
  Blocks,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crown,
  DollarSign,
  GitBranch,
  HeartPulse,
  Layers,
  LogOut,
  PackagePlus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  UserCheck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/Primitives";

export type SellerTab =
  | "overview"
  | "customers"
  | "customer_detail"
  | "customer_activity"
  | "subscriptions"
  | "editions"
  | "features"
  | "addons"
  | "entitlements"
  | "limits"
  | "pricing"
  | "global_config"
  | "dependencies"
  | "snapshots"
  | "factory"
  | "audit"
  | "health"
  | "notifications"
  | "account"
  | "theme";

export interface SellerNavGroup {
  id: string;
  label: string;
  items: Array<{ id: SellerTab; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

export const SELLER_NAV_GROUPS: SellerNavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    items: [{ id: "overview", label: "Dashboard", icon: Activity }],
  },
  {
    id: "customers",
    label: "Customers",
    items: [
      { id: "customers", label: "Organisations", icon: Building2 },
      { id: "customer_detail", label: "Customer Details", icon: Users },
      { id: "customer_activity", label: "Customer Activity", icon: UserCheck },
    ],
  },
  {
    id: "commercial",
    label: "Commercial",
    items: [
      { id: "subscriptions", label: "Subscriptions", icon: Layers },
      { id: "editions", label: "Editions", icon: Crown },
      { id: "features", label: "Feature Catalogue", icon: Blocks },
      { id: "addons", label: "Add-ons", icon: PackagePlus },
      { id: "entitlements", label: "Entitlements", icon: ShieldCheck },
      { id: "limits", label: "Usage Limits", icon: Sliders },
      { id: "pricing", label: "Pricing", icon: DollarSign },
    ],
  },
  {
    id: "platform",
    label: "Platform Config",
    items: [
      { id: "global_config", label: "Global Settings", icon: Settings },
      { id: "dependencies", label: "Dependencies", icon: GitBranch },
      { id: "snapshots", label: "Snapshots", icon: Archive },
      { id: "factory", label: "Factory Settings", icon: ShieldAlert },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    items: [
      { id: "audit", label: "Audit Logs", icon: ShieldAlert },
      { id: "health", label: "System Health", icon: HeartPulse },
      { id: "notifications", label: "Notifications", icon: Bell },
    ],
  },
  {
    id: "account",
    label: "Account",
    items: [
      { id: "account", label: "Profile & Security", icon: UserCog },
      { id: "theme", label: "Appearance & Theme", icon: Sliders },
    ],
  },
];

export function getBreadcrumbForTab(tab: SellerTab): { group: string; label: string } {
  for (const g of SELLER_NAV_GROUPS) {
    const found = g.items.find((i) => i.id === tab);
    if (found) return { group: g.label, label: found.label };
  }
  return { group: "Overview", label: "Dashboard" };
}

export function SellerSidebar({
  tab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onLogout,
  unreadAlertsCount = 0,
}: {
  tab: SellerTab;
  onSelectTab: (tab: SellerTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
  unreadAlertsCount?: number;
}) {
  const [navSearch, setNavSearch] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    overview: true,
    customers: true,
    commercial: true,
    platform: true,
    operations: true,
    account: true,
  });

  const toggleGroup = (gid: string) => {
    setOpenGroups((prev) => ({ ...prev, [gid]: !prev[gid] }));
  };

  const term = navSearch.trim().toLowerCase();

  const renderGroups = (isMobile: boolean) => (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-[var(--border-color)]">
        {(!collapsed || isMobile) && (
          <div className="flex items-center gap-2 min-w-0">
            <div className="seller-accent-solid flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
              <Crown className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold uppercase tracking-wider truncate">
                CricPulse
              </div>
              <div className="seller-accent-text text-[10px] font-semibold uppercase tracking-wider truncate">
                Seller Control
              </div>
            </div>
          </div>
        )}
        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-theme-secondary hover:bg-sky-500/10"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="rounded-lg p-1.5 text-theme-secondary hover:bg-sky-500/10"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      {(!collapsed || isMobile) && (
        <div className="px-3 pt-3">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-theme-muted absolute left-2.5 top-2.5" />
            <Input
              className="h-8 pl-8 text-xs"
              placeholder="Jump to section..."
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
            />
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-2">
        {SELLER_NAV_GROUPS.map((grp) => {
          const items = term
            ? grp.items.filter((i) => i.label.toLowerCase().includes(term) || grp.label.toLowerCase().includes(term))
            : grp.items;
          if (items.length === 0) return null;
          const isOpen = openGroups[grp.id] !== false || !!term;

          return (
            <div key={grp.id} className="space-y-0.5">
              {(!collapsed || isMobile) && (
                <button
                  type="button"
                  onClick={() => toggleGroup(grp.id)}
                  className="flex w-full items-center justify-between px-2 py-1.5 text-[10px] font-bold uppercase tracking-widest opacity-70 hover:opacity-100"
                >
                  <span>{grp.label}</span>
                  {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                </button>
              )}
              {(isOpen || collapsed) &&
                items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => {
                        onSelectTab(item.id);
                        if (isMobile) onCloseMobile();
                      }}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                        collapsed && !isMobile ? "justify-center" : "",
                        active
                          ? "seller-accent-soft font-semibold"
                          : "opacity-85 hover:opacity-100 hover:bg-white/10"
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!collapsed || isMobile) && (
                        <span className="truncate flex-1 text-left">{item.label}</span>
                      )}
                      {(!collapsed || isMobile) && item.id === "notifications" && unreadAlertsCount > 0 && (
                        <span className="seller-accent-solid rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none">
                          {unreadAlertsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          );
        })}
      </nav>

      <div className="p-2 border-t border-[var(--border-color)]">
        <button
          type="button"
          onClick={onLogout}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/10",
            collapsed && !isMobile ? "justify-center" : ""
          )}
          title="Logout"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={cn(
          "seller-sidebar hidden lg:flex shrink-0 flex-col border-r border-[var(--border-color)] transition-all duration-200",
          collapsed ? "w-16" : "w-64"
        )}
      >
        {renderGroups(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" onClick={onCloseMobile} />
          <aside className="seller-sidebar relative z-10 w-68 max-w-[80vw] border-r border-[var(--border-color)] h-full flex flex-col">
            {renderGroups(true)}
          </aside>
        </div>
      )}
    </>
  );
}
