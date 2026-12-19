import React, { useEffect, useState } from "react";
import {
  Activity,
  Archive,
  Bell,
  CheckCircle2,
  ChevronRight,
  Crown,
  GitBranch,
  HeartPulse,
  KeyRound,
  Lock,
  Menu,
  RefreshCw,
  Search,
  ShieldAlert,
  Sliders,
  Trash2,
  Users,
} from "lucide-react";
import { useToastStore } from "@/stores/useToastStore";
import { useSellerThemeStore, type SellerAccentColor, type SellerSidebarStyle, type SellerThemeMode } from "@/stores/useSellerThemeStore";
import { ActionMenu, Badge, Button, Card, ConfirmDialog, Input, Select, StatusPill } from "@/components/ui/Primitives";
import { formatINR } from "@/lib/utils";
import { getBreadcrumbForTab, SellerSidebar, type SellerTab } from "@/components/seller/SellerNav";
import { CustomerDetailWorkspace } from "@/components/seller/CustomerDetailWorkspace";

async function sellerFetch<T = any>(path: string, token: string | null, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(`/api/seller${path}`, { ...options, headers });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const msg = typeof data.detail === "string" ? data.detail : data.detail?.message || `Error (${res.status})`;
    const err: any = new Error(msg);
    err.status = res.status;
    err.detailObj = data.detail;
    throw err;
  }
  return data as T;
}

export function SellerPortalPage() {
  const { push } = useToastStore();
  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.localStorage?.getItem("cricpulse_seller_token") ?? null;
    } catch {
      return null;
    }
  });
  const [sellerUser, setSellerUser] = useState<any>(null);
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [loginForm, setLoginForm] = useState({ identifier: "", password: "" });

  const [tab, setTab] = useState<SellerTab>("overview");
  const { mode: sellerThemeMode, accent: sellerAccent, sidebarStyle, setMode: setSellerThemeMode, setAccent: setSellerAccent, setSidebarStyle, resetDefaults: resetSellerTheme } = useSellerThemeStore();
  const effectiveSellerTheme =
    sellerThemeMode === "system" && typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches
      ? "light"
      : sellerThemeMode === "light"
      ? "light"
      : "night";
  const [customerSubTab, setCustomerSubTab] = useState<"overview" | "subscription" | "entitlements" | "usage" | "activity">("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [custSearch, setCustSearch] = useState("");
  const [custEditionFilter, setCustEditionFilter] = useState("");
  const [custStatusFilter, setCustStatusFilter] = useState("");
  const [showCreateCustomerModal, setShowCreateCustomerModal] = useState(false);

  const [editions, setEditions] = useState<any[]>([]);
  const [features, setFeatures] = useState<any[]>([]);
  const [addons, setAddons] = useState<any[]>([]);
  const [globalConfig, setGlobalConfig] = useState<Record<string, any>>({});
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [platformSnapshots, setPlatformSnapshots] = useState<any[]>([]);
  const [inquiries, setInquiries] = useState<{ new_count: number; items: any[] }>({ new_count: 0, items: [] });
  const [emailStatus, setEmailStatus] = useState<{
    transport_mode?: string;
    resend_configured?: boolean;
    smtp_configured?: boolean;
    email_from?: string;
    recent_emails?: any[];
  } | null>(null);
  const [sellerPayments, setSellerPayments] = useState<{
    razorpay_configured?: boolean;
    stripe_configured?: boolean;
    total_paid_inr?: number;
    items?: any[];
  } | null>(null);
  const [testEmailTo, setTestEmailTo] = useState("");
  const [snapName, setSnapName] = useState("");

  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauth_uri: string; qr_data_uri?: string } | null>(null);
  const [mfaConfirmCode, setMfaConfirmCode] = useState("");
  const [mfaConfirmPw, setMfaConfirmPw] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [mfaDisablePw, setMfaDisablePw] = useState("");
  const [mfaDisableCode, setMfaDisableCode] = useState("");
  const [mfaRegenPw, setMfaRegenPw] = useState("");
  const [mfaRegenCode, setMfaRegenCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    action: (() => Promise<void>) | null;
  }>({ open: false, title: "", description: "", confirmLabel: "Confirm", action: null });

  const [newCustomer, setNewCustomer] = useState({
    name: "",
    org_type: "local_organiser",
    contact_email: "",
    admin_full_name: "",
    admin_username: "",
    admin_password: "",
    edition_code: "starter",
    billing_cycle: "trial",
    duration_days: 14,
  });

  const [editingEdition, setEditingEdition] = useState<any | null>(null);
  const [editingAddon, setEditingAddon] = useState<any | null>(null);

  const [newEdition, setNewEdition] = useState({
    code: "",
    name: "",
    description: "",
    customer_description: "",
    monthly_price_inr: 2999,
    annual_price_inr: 29990,
    price_tag_label: "",
    trial_days: 0,
    trial_enabled: false,
    trial_claim_note: "Provisioned on request via Trial Onboarding / Sales Activation",
    feature_keys: ["core_tournament", "team_management", "player_management"],
    max_active_tournaments: 2,
    max_teams_per_tournament: 12,
    max_players_per_tournament: 200,
    max_users: 15,
  });

  const [newFeature, setNewFeature] = useState({
    key: "",
    name: "",
    description: "",
    category: "core",
    dependencies_csv: "",
    is_addon_eligible: true,
  });

  const [newAddon, setNewAddon] = useState({
    code: "",
    name: "",
    description: "",
    monthly_price_inr: 799,
    annual_price_inr: 7990,
    one_time_price_inr: 0,
    billing_type: "recurring",
    feature_keys: ["broadcast_studio"],
  });

  const [factoryAuth, setFactoryAuth] = useState({ password: "", totp_code: "", confirm_phrase: "" });

  const loadAll = async (tok: string) => {
    try {
      const [me, ov, custs, eds, feats, ads, gc, logs, snaps, inqs, eml, pays] = await Promise.all([
        sellerFetch("/auth/me", tok),
        sellerFetch("/overview", tok),
        sellerFetch(`/customers?search=${encodeURIComponent(custSearch)}&edition_code=${encodeURIComponent(custEditionFilter)}&status_filter=${encodeURIComponent(custStatusFilter)}`, tok),
        sellerFetch("/editions", tok),
        sellerFetch("/features", tok),
        sellerFetch("/addons", tok),
        sellerFetch("/global-config", tok),
        sellerFetch("/audit-logs", tok),
        sellerFetch("/snapshots", tok).catch(() => []),
        sellerFetch("/inquiries", tok).catch(() => ({ new_count: 0, items: [] })),
        sellerFetch("/email-status", tok).catch(() => null),
        sellerFetch("/payments", tok).catch(() => null),
      ]);
      setSellerUser(me);
      setOverview(ov);
      setCustomers(custs);
      setEditions(eds);
      setFeatures(feats);
      setAddons(ads);
      setGlobalConfig(gc);
      setAuditLogs(logs);
      setPlatformSnapshots(snaps || []);
      setInquiries(inqs || { new_count: 0, items: [] });
      setEmailStatus(eml);
      setSellerPayments(pays);
    } catch (err: any) {
      if (err.status === 401 || err.status === 403) {
        window.localStorage?.removeItem("cricpulse_seller_token");
        setToken(null);
        setSellerUser(null);
      }
    }
  };

  useEffect(() => {
    if (token) {
      loadAll(token);
    }
  }, [token]);

  const refreshCustomers = async () => {
    if (!token) return;
    const custs = await sellerFetch(
      `/customers?search=${encodeURIComponent(custSearch)}&edition_code=${encodeURIComponent(custEditionFilter)}&status_filter=${encodeURIComponent(custStatusFilter)}`,
      token
    );
    setCustomers(custs);
  };

  const inspectCustomer = async (
    orgId: number,
    targetTab?: SellerTab,
    subTab: "overview" | "subscription" | "entitlements" | "usage" | "activity" = "overview"
  ) => {
    if (!token) return;
    const detail = await sellerFetch(`/customers/${orgId}`, token);
    setSelectedCustomer(detail);
    setCustomerSubTab(subTab);
    if (targetTab) setTab(targetTab);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await sellerFetch<any>("/auth/login", null, {
        method: "POST",
        body: JSON.stringify(loginForm),
      });
      if (res.mfa_required) {
        setMfaChallenge(res.challenge_token);
        push({ title: "MFA Code Required", variant: "info" });
        return;
      }
      window.localStorage?.setItem("cricpulse_seller_token", res.access_token);
      setToken(res.access_token);
      push({ title: "Seller Control Centre Unlocked", variant: "success" });
    } catch (err: any) {
      push({ title: "Seller Login Failed", description: err.message, variant: "error" });
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await sellerFetch<any>("/auth/mfa/verify", null, {
        method: "POST",
        body: JSON.stringify({ challenge_token: mfaChallenge, code: mfaCode }),
      });
      window.localStorage?.setItem("cricpulse_seller_token", res.access_token);
      setMfaChallenge(null);
      setMfaCode("");
      setToken(res.access_token);
      push({ title: "MFA Verified", variant: "success" });
    } catch (err: any) {
      push({ title: "MFA Failed", description: err.message, variant: "error" });
    }
  };

  const handleLogout = async () => {
    try {
      if (token) await sellerFetch("/auth/logout", token, { method: "POST" });
    } catch {
      // ignore
    }
    window.localStorage?.removeItem("cricpulse_seller_token");
    setToken(null);
    setSellerUser(null);
  };

  if (!token) {
    return (
      <div className="stadium-bg min-h-screen flex items-center justify-center p-4">
        <Card glow className="w-full max-w-md p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20 text-amber-500">
              <Lock className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary">
                Seller Control Centre
              </h1>
              <p className="text-xs text-theme-muted">Isolated platform-owner &amp; commercial entitlement portal</p>
            </div>
          </div>

          {mfaChallenge ? (
            <form onSubmit={handleMfaVerify} className="space-y-4">
              <div className="text-xs text-theme-secondary">
                Enter your 6-digit TOTP authenticator code or one-time recovery code:
              </div>
              <Input
                placeholder="123456 or XXXX-XXXX"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                required
              />
              <Button type="submit" variant="gold" className="w-full">Verify MFA &amp; Enter</Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setMfaChallenge(null)}>
                Back to Password
              </Button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <Input
                placeholder="Seller Username or Email"
                value={loginForm.identifier}
                onChange={(e) => setLoginForm({ ...loginForm, identifier: e.target.value })}
                required
              />
              <Input
                type="password"
                placeholder="Seller Password"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                required
              />
              <Button type="submit" variant="gold" className="w-full">
                Authenticate Seller Session
              </Button>
            </form>
          )}
        </Card>
      </div>
    );
  }

  const crumb = getBreadcrumbForTab(tab);

  const renderCustomerTable = () => (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
            <Users className="h-5 w-5 text-sky-500" /> Customer Organisations
          </h2>
          <p className="text-xs text-theme-muted">Select an organisation to manage its subscription, entitlements, usage, or activity.</p>
        </div>
        <Button size="sm" variant="primary" onClick={() => setShowCreateCustomerModal((v) => !v)}>
          {showCreateCustomerModal ? "Close Form" : "+ New Organisation"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-full sm:w-52 h-9 text-xs" placeholder="Search org or email..." value={custSearch} onChange={(e) => setCustSearch(e.target.value)} />
        <Select className="w-full sm:w-40 h-9 text-xs" value={custEditionFilter} onChange={(e) => setCustEditionFilter(e.target.value)}>
          <option value="">All Editions</option>
          {editions.map((ed) => <option key={ed.code} value={ed.code}>{ed.name}</option>)}
        </Select>
        <Select className="w-full sm:w-36 h-9 text-xs" value={custStatusFilter} onChange={(e) => setCustStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="trialing">Trialing</option>
          <option value="suspended">Suspended</option>
          <option value="expired">Expired</option>
        </Select>
        <Button size="sm" variant="outline" onClick={refreshCustomers}>
          <Search className="h-3.5 w-3.5" /> Apply
        </Button>
      </div>

      {showCreateCustomerModal && (
        <div className="surface-inset rounded-xl p-4 space-y-3 border border-[var(--border-color)]">
          <div className="text-xs font-bold uppercase text-sky-500">Provision New Customer Organisation</div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Input placeholder="Organisation Name" value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} />
            <Input placeholder="Contact Email" type="email" value={newCustomer.contact_email} onChange={(e) => setNewCustomer({ ...newCustomer, contact_email: e.target.value })} />
            <Input placeholder="Admin Full Name" value={newCustomer.admin_full_name} onChange={(e) => setNewCustomer({ ...newCustomer, admin_full_name: e.target.value })} />
            <Input placeholder="Admin Username" value={newCustomer.admin_username} onChange={(e) => setNewCustomer({ ...newCustomer, admin_username: e.target.value })} />
            <Input placeholder="Admin Password (min 8)" type="password" value={newCustomer.admin_password} onChange={(e) => setNewCustomer({ ...newCustomer, admin_password: e.target.value })} />
            <Select value={newCustomer.edition_code} onChange={(e) => setNewCustomer({ ...newCustomer, edition_code: e.target.value })}>
              {editions.map((ed) => <option key={ed.code} value={ed.code}>{ed.name}</option>)}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowCreateCustomerModal(false)}>Cancel</Button>
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                try {
                  await sellerFetch("/customers", token, { method: "POST", body: JSON.stringify(newCustomer) });
                  push({ title: "Customer Provisioned", variant: "success" });
                  setShowCreateCustomerModal(false);
                  refreshCustomers();
                } catch (err: any) {
                  push({ title: "Error", description: err.message, variant: "error" });
                }
              }}
            >
              Create Customer
            </Button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
            <tr>
              <th className="p-2.5">Organisation</th>
              <th className="p-2.5">Edition</th>
              <th className="p-2.5">Status</th>
              <th className="p-2.5">Usage (Tourn / Users)</th>
              <th className="p-2.5">Add-ons</th>
              <th className="p-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-color)]">
            {customers.map((c) => (
              <tr key={c.id} className="hover:bg-sky-500/5">
                <td className="p-2.5">
                  <div className="font-semibold text-theme-primary">{c.name}</div>
                  <div className="text-[10px] text-theme-muted">{c.contact_email} · {c.org_type}</div>
                </td>
                <td className="p-2.5">{c.edition?.name || "None"}</td>
                <td className="p-2.5"><StatusPill status={c.status === "suspended" ? "rejected" : c.subscription_status} /></td>
                <td className="p-2.5 font-mono">
                  {c.usage?.active_tournaments}/{c.limits?.max_active_tournaments ?? "∞"} · {c.usage?.users}/{c.limits?.max_users ?? "∞"}
                </td>
                <td className="p-2.5">{(c.active_addons || []).length}</td>
                <td className="p-2.5 text-right">
                  <div className="inline-flex items-center gap-1">
                    <Button size="sm" variant="outline" onClick={() => inspectCustomer(c.id, "customer_detail")}>
                      Open
                    </Button>
                    <ActionMenu
                      items={[
                        { label: "View Details", onClick: () => inspectCustomer(c.id, "customer_detail", "overview") },
                        { label: "Manage Subscription", onClick: () => inspectCustomer(c.id, "customer_detail", "subscription") },
                        { label: "Inspect Entitlements", onClick: () => inspectCustomer(c.id, "customer_detail", "entitlements") },
                        { label: "Usage & Limits", onClick: () => inspectCustomer(c.id, "customer_detail", "usage") },
                        { label: "View Activity", onClick: () => inspectCustomer(c.id, "customer_detail", "activity") },
                        {
                          label: c.status === "suspended" ? "Activate Organisation" : "Suspend Organisation",
                          danger: c.status !== "suspended",
                          onClick: () =>
                            setConfirmState({
                              open: true,
                              title: c.status === "suspended" ? `Activate ${c.name}?` : `Suspend ${c.name}?`,
                              description:
                                c.status === "suspended"
                                  ? "Restores normal operational access for this organisation's users."
                                  : "Temporarily blocks operational access while preserving all tournaments, players, and configuration data.",
                              confirmLabel: c.status === "suspended" ? "Activate" : "Suspend",
                              action: async () => {
                                await sellerFetch(`/customers/${c.id}/status`, token, {
                                  method: "PATCH",
                                  body: JSON.stringify({ status: c.status === "suspended" ? "active" : "suspended" }),
                                });
                                push({ title: "Organisation Status Updated", variant: "success" });
                                refreshCustomers();
                                if (selectedCustomer?.organisation?.id === c.id) inspectCustomer(c.id);
                              },
                            }),
                        },
                      ]}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );

  return (
    <div
      data-theme={effectiveSellerTheme}
      data-seller-accent={sellerAccent}
      data-seller-sidebar={sidebarStyle}
      className="stadium-bg min-h-screen flex overflow-x-hidden"
    >
      <SellerSidebar
        tab={tab}
        onSelectTab={(t) => setTab(t)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onLogout={handleLogout}
        unreadAlertsCount={inquiries.new_count}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Slim Sticky Top Bar with Breadcrumbs */}
        <header className="theme-header sticky top-0 z-30 border-b border-[var(--border-color)] backdrop-blur-xl px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-[var(--border-color)] p-1.5 text-theme-secondary hover:text-theme-primary"
              aria-label="Open Seller Menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="hidden md:inline-flex items-center gap-1.5 text-theme-muted font-medium">
                Seller Control
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 text-theme-secondary font-medium">
                {crumb.group}
                <ChevronRight className="h-3.5 w-3.5 text-theme-muted shrink-0" />
              </span>
              <span className="seller-accent-text font-semibold truncate">{crumb.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab("notifications")}
              className="relative flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2.5 py-1.5 text-xs hover:opacity-90"
              title="Buyer Trial & Quote Inquiries"
            >
              <Bell className="h-3.5 w-3.5 seller-accent-text" />
              {inquiries.new_count > 0 && (
                <span className="seller-accent-solid rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none">
                  {inquiries.new_count} New
                </span>
              )}
            </button>
            <Button size="sm" variant="ghost" onClick={() => loadAll(token)} title="Sync Portal Data">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <button
              type="button"
              onClick={() => setTab("account")}
              className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2 sm:px-2.5 py-1 text-xs hover:border-amber-500/40 shrink-0"
              title={sellerUser?.full_name || "Seller Account"}
            >
              <span className="hidden sm:inline font-semibold text-theme-primary truncate max-w-[120px]">{sellerUser?.full_name || "Seller"}</span>
              <Badge variant={sellerUser?.mfa_enabled ? "sold" : "default"}>
                {sellerUser?.mfa_enabled ? "MFA" : "No MFA"}
              </Badge>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {tab === "overview" && overview && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  ["Total Customers", overview.total_customers, "text-theme-primary"],
                  ["Active Orgs", overview.active_customers, "text-emerald-500"],
                  ["Trial Customers", overview.trial_customers, "text-sky-500"],
                  ["Active Subscriptions", overview.active_subscriptions, "text-amber-500"],
                  ["Suspended Orgs", overview.suspended_organisations, "text-rose-500"],
                ].map(([label, val, color]) => (
                  <Card key={String(label)} className="p-4">
                    <div className="text-[11px] uppercase text-theme-muted">{label}</div>
                    <div className={`mt-1 font-mono text-2xl font-bold ${color}`}>{val}</div>
                  </Card>
                ))}
                {(overview.payment_provider_integrated || (overview.paid_transactions_count ?? 0) > 0) && (
                  <Card className="p-4">
                    <div className="text-[11px] uppercase text-theme-muted">Verified Revenue</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-emerald-500">
                      {formatINR(overview.total_revenue_inr || 0)}
                    </div>
                  </Card>
                )}
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card className="p-5 space-y-3">
                  <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Edition Distribution</h2>
                  {Object.entries(overview.edition_distribution || {}).map(([name, cnt]: any) => (
                    <div key={name} className="surface-inset flex justify-between rounded-lg px-3 py-2 text-xs">
                      <span className="font-semibold text-theme-primary">{name}</span>
                      <span className="font-mono text-sky-500 font-bold">{cnt}</span>
                    </div>
                  ))}
                  <div className="text-[11px] text-theme-muted pt-2">{overview.revenue_note}</div>
                </Card>

                <Card className="p-5 space-y-3">
                  <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Recent Seller Activities</h2>
                  <div className="max-h-60 overflow-y-auto space-y-2">
                    {(overview.recent_activities || []).map((a: any) => (
                      <div key={a.id} className="surface-inset flex justify-between rounded-lg px-3 py-2 text-xs">
                        <span className="font-mono text-amber-500">{a.action}</span>
                        <span className="text-theme-muted">{a.entity_type} #{a.entity_id}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            </div>
          )}

          {tab === "customers" && renderCustomerTable()}

          {(tab === "customer_detail" || tab === "customer_activity") && (
            <div className="space-y-6">
              {!selectedCustomer ? (
                <Card className="p-6 text-center space-y-3">
                  <p className="text-xs text-theme-muted">Select an organisation below to open its details.</p>
                  {renderCustomerTable()}
                </Card>
              ) : (
                <CustomerDetailWorkspace
                  key={`${selectedCustomer.organisation.id}-${customerSubTab}-${tab}`}
                  customer={selectedCustomer}
                  editions={editions}
                  features={features}
                  addons={addons}
                  sellerFetch={sellerFetch}
                  token={token}
                  onReloadCustomer={(id) => inspectCustomer(id)}
                  onRefreshList={refreshCustomers}
                  onConfirmAction={(cfg) => setConfirmState({ open: true, ...cfg })}
                  initialSubTab={tab === "customer_activity" ? "activity" : customerSubTab}
                />
              )}
            </div>
          )}

          {tab === "subscriptions" && (
            <div className="space-y-6">
              <Card className="p-5 space-y-4">
                <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Customer Subscriptions</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
                      <tr><th className="p-2.5">Organisation</th><th className="p-2.5">Package</th><th className="p-2.5">Cycle</th><th className="p-2.5">Status</th><th className="p-2.5">Days Left</th><th className="p-2.5 text-right">Manage</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)]">
                      {customers.map((c) => (
                        <tr key={c.id}>
                          <td className="p-2.5 font-semibold text-theme-primary">{c.name}</td>
                          <td className="p-2.5">{c.edition?.name || "None"}</td>
                          <td className="p-2.5 uppercase">{c.billing_cycle || "monthly"}</td>
                          <td className="p-2.5"><StatusPill status={c.subscription_status} /></td>
                          <td className="p-2.5 font-mono">{c.days_remaining}d</td>
                          <td className="p-2.5 text-right">
                            <Button size="sm" variant="outline" onClick={() => inspectCustomer(c.id, "customer_detail", "subscription")}>Manage Agreement</Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card className="p-5 space-y-4">
                <div>
                  <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Gateway &amp; Payment Ledger</h2>
                  <p className="text-xs text-theme-muted">
                    Razorpay: <strong>{sellerPayments?.razorpay_configured ? "Configured" : "Not Set"}</strong> · Stripe:{" "}
                    <strong>{sellerPayments?.stripe_configured ? "Configured" : "Not Set"}</strong> · Settled Revenue:{" "}
                    <strong className="font-mono text-emerald-500">{formatINR(sellerPayments?.total_paid_inr || 0)}</strong>
                  </p>
                </div>
                {(sellerPayments?.items?.length ?? 0) === 0 ? (
                  <p className="text-xs text-theme-muted py-4 text-center">No checkout transactions recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
                        <tr><th className="p-2">Ref</th><th className="p-2">Organisation</th><th className="p-2">Item</th><th className="p-2">Gateway</th><th className="p-2">Amount</th><th className="p-2">Status</th></tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)]">
                        {(sellerPayments?.items || []).map((tx: any) => (
                          <tr key={tx.transaction_uid}>
                            <td className="p-2 font-mono">{tx.transaction_uid}</td>
                            <td className="p-2 font-semibold text-theme-primary">{tx.organisation_name || tx.buyer_email}</td>
                            <td className="p-2">{tx.item_name} ({tx.billing_cycle})</td>
                            <td className="p-2 uppercase font-mono">{tx.provider}</td>
                            <td className="p-2 font-mono">{formatINR(tx.amount_inr)}</td>
                            <td className="p-2"><StatusPill status={tx.status === "paid" ? "approved" : tx.status === "failed" ? "rejected" : "pending"} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}

          {tab === "entitlements" && (
            <Card className="p-5 space-y-4">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Effective Organisation Entitlements</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
                    <tr><th className="p-2.5">Organisation</th><th className="p-2.5">Base Edition</th><th className="p-2.5">Active Add-ons</th><th className="p-2.5 text-right">Inspect</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <td className="p-2.5 font-semibold text-theme-primary">{c.name}</td>
                        <td className="p-2.5">{c.edition?.name || "None"}</td>
                        <td className="p-2.5">{(c.active_addons || []).map((a: any) => a.name).join(", ") || "None"}</td>
                        <td className="p-2.5 text-right">
                          <Button size="sm" variant="outline" onClick={() => inspectCustomer(c.id, "customer_detail", "entitlements")}>Inspect</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {tab === "limits" && (
            <Card className="p-5 space-y-4">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Resource Limits &amp; Consumption</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
                    <tr><th className="p-2.5">Organisation</th><th className="p-2.5">Tournaments</th><th className="p-2.5">Teams/Tourn</th><th className="p-2.5">Players/Tourn</th><th className="p-2.5">Users</th><th className="p-2.5 text-right">Override</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <td className="p-2.5 font-semibold text-theme-primary">{c.name}</td>
                        <td className="p-2.5 font-mono">{c.usage?.active_tournaments ?? 0} / {c.limits?.max_active_tournaments ?? "∞"}</td>
                        <td className="p-2.5 font-mono">{c.usage?.max_teams_in_any_tournament ?? 0} / {c.limits?.max_teams_per_tournament ?? "∞"}</td>
                        <td className="p-2.5 font-mono">{c.usage?.max_players_in_any_tournament ?? 0} / {c.limits?.max_players_per_tournament ?? "∞"}</td>
                        <td className="p-2.5 font-mono">{c.usage?.users ?? 0} / {c.limits?.max_users ?? "∞"}</td>
                        <td className="p-2.5 text-right">
                          <Button size="sm" variant="outline" onClick={() => inspectCustomer(c.id, "customer_detail", "usage")}>Adjust</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {(tab === "editions" || tab === "pricing") && (
            <div className="space-y-6">
              {editingEdition && (
                <Card glow className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-theme-primary">
                      Edit Edition &amp; Price Tag: {editingEdition.name} ({editingEdition.code})
                    </h3>
                    <Button size="sm" variant="ghost" onClick={() => setEditingEdition(null)}>
                      Cancel
                    </Button>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="mb-1 block text-theme-muted">Display Name</label>
                      <Input value={editingEdition.name} onChange={(e) => setEditingEdition({ ...editingEdition, name: e.target.value })} />
                    </div>
                    <div>
                      <label className="mb-1 block text-theme-muted">Monthly Price (INR)</label>
                      <Input type="number" min={0} value={editingEdition.monthly_price_inr} onChange={(e) => setEditingEdition({ ...editingEdition, monthly_price_inr: Number(e.target.value) })} />
                    </div>
                    <div>
                      <label className="mb-1 block text-theme-muted">Annual Price (INR)</label>
                      <Input type="number" min={0} value={editingEdition.annual_price_inr} onChange={(e) => setEditingEdition({ ...editingEdition, annual_price_inr: Number(e.target.value) })} />
                    </div>
                    <div>
                      <label className="mb-1 block text-theme-muted">Custom Price Tag Label (Optional)</label>
                      <Input placeholder="e.g. ₹1,499/mo or Custom Quote" value={editingEdition.price_tag_label || ""} onChange={(e) => setEditingEdition({ ...editingEdition, price_tag_label: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs items-end">
                    <label className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 h-10 cursor-pointer">
                      <input type="checkbox" checked={Boolean(editingEdition.trial_enabled)} onChange={(e) => setEditingEdition({ ...editingEdition, trial_enabled: e.target.checked })} />
                      <span className="text-theme-primary font-medium">Enable Trial Offer</span>
                    </label>
                    <div>
                      <label className="mb-1 block text-theme-muted">Trial Days (0 = hide)</label>
                      <Input type="number" min={0} max={365} disabled={!editingEdition.trial_enabled} value={editingEdition.trial_days ?? 0} onChange={(e) => setEditingEdition({ ...editingEdition, trial_days: Number(e.target.value) })} />
                    </div>
                    <div className="lg:col-span-2">
                      <label className="mb-1 block text-theme-muted">How Customer Claims Trial (Shown on Buyers Page)</label>
                      <Input disabled={!editingEdition.trial_enabled} value={editingEdition.trial_claim_note || ""} onChange={(e) => setEditingEdition({ ...editingEdition, trial_claim_note: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="mb-1 block text-theme-muted">Customer Description</label>
                      <Input value={editingEdition.customer_description || ""} onChange={(e) => setEditingEdition({ ...editingEdition, customer_description: e.target.value })} />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="mb-1 block text-theme-muted">Max Tourns</label>
                        <Input type="number" min={1} value={editingEdition.limits_json?.max_active_tournaments ?? 1} onChange={(e) => setEditingEdition({ ...editingEdition, limits_json: { ...(editingEdition.limits_json || {}), max_active_tournaments: Number(e.target.value) } })} />
                      </div>
                      <div>
                        <label className="mb-1 block text-theme-muted">Max Teams</label>
                        <Input type="number" min={1} value={editingEdition.limits_json?.max_teams_per_tournament ?? 8} onChange={(e) => setEditingEdition({ ...editingEdition, limits_json: { ...(editingEdition.limits_json || {}), max_teams_per_tournament: Number(e.target.value) } })} />
                      </div>
                      <div>
                        <label className="mb-1 block text-theme-muted">Max Players</label>
                        <Input type="number" min={1} value={editingEdition.limits_json?.max_players_per_tournament ?? 120} onChange={(e) => setEditingEdition({ ...editingEdition, limits_json: { ...(editingEdition.limits_json || {}), max_players_per_tournament: Number(e.target.value) } })} />
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs text-theme-primary cursor-pointer">
                      <input type="checkbox" checked={Boolean(editingEdition.is_active_for_purchase)} onChange={(e) => setEditingEdition({ ...editingEdition, is_active_for_purchase: e.target.checked })} />
                      Visible on Public Buyers Page (`/buyers`)
                    </label>
                    <Button
                      variant="primary"
                      onClick={async () => {
                        try {
                          await sellerFetch(`/editions/${editingEdition.id}`, token, {
                            method: "PATCH",
                            body: JSON.stringify({
                              code: editingEdition.code,
                              name: editingEdition.name,
                              description: editingEdition.description || "",
                              customer_description: editingEdition.customer_description || "",
                              monthly_price_inr: editingEdition.monthly_price_inr,
                              annual_price_inr: editingEdition.annual_price_inr,
                              price_tag_label: editingEdition.price_tag_label || null,
                              trial_days: editingEdition.trial_days ?? 0,
                              trial_enabled: Boolean(editingEdition.trial_enabled),
                              trial_claim_note: editingEdition.trial_claim_note || "Provisioned on request via Trial Onboarding / Sales Activation",
                              is_active_for_purchase: Boolean(editingEdition.is_active_for_purchase),
                              support_level: editingEdition.support_level || "standard",
                              storage_limit_mb: editingEdition.storage_limit_mb || 512,
                              limits_json: editingEdition.limits_json || {},
                              feature_keys: editingEdition.feature_keys || [],
                              sort_order: editingEdition.sort_order ?? 10,
                            }),
                          });
                          push({ title: "Edition Price & Settings Saved", variant: "success" });
                          setEditingEdition(null);
                          loadAll(token);
                        } catch (err: any) {
                          push({ title: "Save Failed", description: err.message, variant: "error" });
                        }
                      }}
                    >
                      Save Edition Changes
                    </Button>
                  </div>
                </Card>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                {editions.map((ed) => (
                  <Card key={ed.id} className="p-5 space-y-3">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <div className="font-display text-lg font-bold text-theme-primary">{ed.name}</div>
                        <div className="font-mono text-xs text-sky-500">{ed.code} · {ed.support_level}</div>
                      </div>
                      <div className="text-right font-mono text-sm shrink-0">
                        <div className="text-amber-500 font-bold">
                          {ed.price_tag_label ? ed.price_tag_label : `${formatINR(ed.monthly_price_inr)}/mo`}
                        </div>
                        <div className="text-xs text-theme-muted">{formatINR(ed.annual_price_inr)}/yr</div>
                      </div>
                    </div>
                    <p className="text-xs text-theme-secondary">{ed.customer_description || ed.description}</p>
                    <div className="text-xs text-theme-muted">
                      Limits: {ed.limits_json?.max_active_tournaments} tournaments · {ed.limits_json?.max_teams_per_tournament} teams · {ed.limits_json?.max_players_per_tournament} players
                    </div>
                    <div className="text-xs text-theme-muted">
                      {ed.trial_enabled && ed.trial_days > 0
                        ? `Trial: ${ed.trial_days} days (${ed.trial_claim_note || "On request"})`
                        : "Trial: Disabled on storefront"}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(ed.feature_keys || []).map((fk: string) => (
                        <span key={fk} className="rounded bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-600 dark:text-sky-400">{fk}</span>
                      ))}
                    </div>
                    <div className="pt-1 flex justify-end">
                      <Button size="sm" variant="outline" onClick={() => setEditingEdition(JSON.parse(JSON.stringify(ed)))}>
                        Edit Price &amp; Plan
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>

              {tab === "editions" && (
                <Card className="p-5 space-y-3">
                  <h3 className="font-display text-lg font-bold text-theme-primary">Create Dynamic Edition</h3>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <Input placeholder="Code (e.g. district_cup)" value={newEdition.code} onChange={(e) => setNewEdition({ ...newEdition, code: e.target.value })} />
                    <Input placeholder="Edition Name" value={newEdition.name} onChange={(e) => setNewEdition({ ...newEdition, name: e.target.value })} />
                    <Input type="number" placeholder="Monthly Price (INR)" value={newEdition.monthly_price_inr} onChange={(e) => setNewEdition({ ...newEdition, monthly_price_inr: Number(e.target.value) })} />
                    <Input placeholder="Custom Price Tag (optional)" value={newEdition.price_tag_label} onChange={(e) => setNewEdition({ ...newEdition, price_tag_label: e.target.value })} />
                  </div>
                  <Button
                    variant="gold"
                    onClick={async () => {
                      try {
                        await sellerFetch("/editions", token, {
                          method: "POST",
                          body: JSON.stringify({
                            ...newEdition,
                            limits_json: {
                              max_active_tournaments: newEdition.max_active_tournaments,
                              max_teams_per_tournament: newEdition.max_teams_per_tournament,
                              max_players_per_tournament: newEdition.max_players_per_tournament,
                              max_users: newEdition.max_users,
                            },
                          }),
                        });
                        push({ title: "Edition Created", variant: "success" });
                        loadAll(token);
                      } catch (err: any) {
                        push({ title: "Error", description: err.message, variant: "error" });
                      }
                    }}
                  >
                    Create Edition
                  </Button>
                </Card>
              )}
            </div>
          )}

          {(tab === "features" || tab === "dependencies") && (
            <div className="space-y-6">
              <Card className="p-5 overflow-x-auto">
                <h2 className="mb-3 font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
                  {tab === "dependencies" ? <GitBranch className="h-5 w-5 text-purple-400" /> : null}
                  {tab === "dependencies" ? "Feature Prerequisite Dependencies" : "Central Feature Catalogue"}
                </h2>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
                    <tr><th className="p-2">Key</th><th className="p-2">Module</th><th className="p-2">Prerequisites</th><th className="p-2">Status</th><th className="p-2 text-right">Action</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {features.map((f) => (
                      <tr key={f.id}>
                        <td className="p-2 font-mono text-sky-500">{f.key}</td>
                        <td className="p-2"><div className="font-semibold text-theme-primary">{f.name}</div><div className="text-[10px] text-theme-muted">{f.description}</div></td>
                        <td className="p-2 font-mono text-[10px]">{(f.dependencies_json || []).join(", ") || "None"}</td>
                        <td className="p-2"><StatusPill status={f.is_retired ? "rejected" : f.is_active ? "approved" : "pending"} /></td>
                        <td className="p-2 text-right">
                          <ActionMenu
                            items={[
                              {
                                label: f.is_active ? "Disable Globally" : "Enable Globally",
                                danger: f.is_active,
                                onClick: async () => {
                                  const impact = await sellerFetch(`/features/${f.id}/impact`, token);
                                  setConfirmState({
                                    open: true,
                                    title: f.is_active ? `Disable ${f.name}?` : `Enable ${f.name}?`,
                                    description: f.is_active
                                      ? `Used by ${impact.editions_using} edition(s) and ${impact.addons_using} add-on(s). Customer historical data is preserved.`
                                      : `Re-enables ${f.name} across all entitled editions and add-ons.`,
                                    confirmLabel: f.is_active ? "Disable Module" : "Enable Module",
                                    action: async () => {
                                      await sellerFetch(`/features/${f.id}`, token, {
                                        method: "PATCH",
                                        body: JSON.stringify({ ...f, is_active: !f.is_active, confirm_impact: true }),
                                      });
                                      push({ title: "Feature Updated", variant: "success" });
                                      loadAll(token);
                                    },
                                  });
                                },
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>

              {tab === "features" && (
                <Card className="p-5 space-y-3">
                  <h3 className="font-display text-lg font-bold uppercase text-theme-primary">Register New Feature Module</h3>
                  <div className="grid sm:grid-cols-4 gap-2.5">
                    <Input placeholder="key (e.g. fantasy_league)" value={newFeature.key} onChange={(e) => setNewFeature({ ...newFeature, key: e.target.value })} />
                    <Input placeholder="Display Name" value={newFeature.name} onChange={(e) => setNewFeature({ ...newFeature, name: e.target.value })} />
                    <Input placeholder="Category" value={newFeature.category} onChange={(e) => setNewFeature({ ...newFeature, category: e.target.value })} />
                    <Input placeholder="Dependencies (comma-sep)" value={newFeature.dependencies_csv} onChange={(e) => setNewFeature({ ...newFeature, dependencies_csv: e.target.value })} />
                  </div>
                  <Button
                    variant="primary"
                    onClick={async () => {
                      try {
                        await sellerFetch("/features", token, {
                          method: "POST",
                          body: JSON.stringify({
                            key: newFeature.key,
                            name: newFeature.name,
                            description: newFeature.description,
                            category: newFeature.category,
                            dependencies_json: newFeature.dependencies_csv.split(",").map((s) => s.trim()).filter(Boolean),
                            is_addon_eligible: newFeature.is_addon_eligible,
                          }),
                        });
                        push({ title: "Feature Created", variant: "success" });
                        loadAll(token);
                      } catch (err: any) {
                        push({ title: "Error", description: err.message, variant: "error" });
                      }
                    }}
                  >
                    Add Feature Definition
                  </Button>
                </Card>
              )}
            </div>
          )}

          {tab === "addons" && (
            <div className="space-y-6">
              {editingAddon && (
                <Card glow className="p-5 space-y-3 text-xs">
                  <div className="flex justify-between items-center">
                    <h3 className="font-display text-lg font-bold text-theme-primary">Edit Add-on Price: {editingAddon.name}</h3>
                    <Button size="sm" variant="ghost" onClick={() => setEditingAddon(null)}>Cancel</Button>
                  </div>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <Input value={editingAddon.name} onChange={(e) => setEditingAddon({ ...editingAddon, name: e.target.value })} />
                    <Input type="number" min={0} placeholder="Monthly INR" value={editingAddon.monthly_price_inr} onChange={(e) => setEditingAddon({ ...editingAddon, monthly_price_inr: Number(e.target.value) })} />
                    <Input type="number" min={0} placeholder="One-Time INR" value={editingAddon.one_time_price_inr ?? 0} onChange={(e) => setEditingAddon({ ...editingAddon, one_time_price_inr: Number(e.target.value) })} />
                    <Button
                      variant="primary"
                      onClick={async () => {
                        try {
                          await sellerFetch(`/addons/${editingAddon.id}`, token, {
                            method: "PATCH",
                            body: JSON.stringify(editingAddon),
                          });
                          push({ title: "Add-on Price Updated", variant: "success" });
                          setEditingAddon(null);
                          loadAll(token);
                        } catch (err: any) {
                          push({ title: "Error", description: err.message, variant: "error" });
                        }
                      }}
                    >
                      Save Add-on Price
                    </Button>
                  </div>
                </Card>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                {addons.map((a) => (
                  <Card key={a.id} className="p-5 space-y-2">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <div className="font-display text-lg font-bold text-theme-primary">{a.name}</div>
                        <div className="font-mono text-xs text-indigo-500">{a.code} · {a.billing_type}</div>
                      </div>
                      <div className="font-mono text-sm font-bold text-amber-500">{formatINR(a.monthly_price_inr)}/mo</div>
                    </div>
                    <p className="text-xs text-theme-secondary">{a.description}</p>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs font-mono text-theme-muted truncate">
                        Features: {(a.feature_keys || []).join(", ")}
                      </span>
                      <Button size="sm" variant="outline" onClick={() => setEditingAddon(JSON.parse(JSON.stringify(a)))}>
                        Edit Price
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
              <Card className="p-5 space-y-3">
                <h3 className="font-display text-lg font-bold uppercase text-theme-primary">Create Independent Add-on</h3>
                <div className="grid sm:grid-cols-3 gap-2.5">
                  <Input placeholder="Code (e.g. addon_drs)" value={newAddon.code} onChange={(e) => setNewAddon({ ...newAddon, code: e.target.value })} />
                  <Input placeholder="Name" value={newAddon.name} onChange={(e) => setNewAddon({ ...newAddon, name: e.target.value })} />
                  <Input type="number" placeholder="Monthly Price (INR)" value={newAddon.monthly_price_inr} onChange={(e) => setNewAddon({ ...newAddon, monthly_price_inr: Number(e.target.value) })} />
                </div>
                <Select
                  multiple
                  className="h-28"
                  value={newAddon.feature_keys}
                  onChange={(e) => setNewAddon({ ...newAddon, feature_keys: Array.from(e.target.selectedOptions).map((o) => o.value) })}
                >
                  {features.filter((f) => f.is_addon_eligible).map((f) => (
                    <option key={f.key} value={f.key}>{f.name} ({f.key})</option>
                  ))}
                </Select>
                <Button
                  variant="purple"
                  onClick={async () => {
                    try {
                      await sellerFetch("/addons", token, { method: "POST", body: JSON.stringify(newAddon) });
                      push({ title: "Add-on Created", variant: "success" });
                      loadAll(token);
                    } catch (err: any) {
                      push({ title: "Error", description: err.message, variant: "error" });
                    }
                  }}
                >
                  Create Add-on
                </Button>
              </Card>
            </div>
          )}

          {tab === "global_config" && (
            <Card className="p-5 space-y-3">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Global Platform Configuration</h2>
              <pre className="surface-inset rounded-lg p-3 text-[11px] overflow-x-auto text-theme-secondary">
                {JSON.stringify(globalConfig, null, 2)}
              </pre>
            </Card>
          )}

          {tab === "snapshots" && (
            <Card className="p-5 space-y-4">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
                <Archive className="h-5 w-5 text-sky-400" /> Platform Configuration Snapshots
              </h2>
              <div className="flex flex-wrap gap-2">
                <Input placeholder="Platform snapshot name" value={snapName} onChange={(e) => setSnapName(e.target.value)} className="max-w-sm" />
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    if (!snapName.trim()) return;
                    try {
                      await sellerFetch("/snapshots", token, { method: "POST", body: JSON.stringify({ name: snapName.trim() }) });
                      setSnapName("");
                      push({ title: "Platform snapshot captured", variant: "success" });
                      loadAll(token);
                    } catch (err: any) {
                      push({ title: "Snapshot failed", description: err.message, variant: "error" });
                    }
                  }}
                >
                  Capture Snapshot
                </Button>
              </div>
              <div className="space-y-2 text-xs">
                {platformSnapshots.map((ps) => (
                  <div key={ps.snapshot_uid} className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-lg p-3">
                    <div>
                      <span className="font-semibold text-theme-primary">{ps.name}</span>{" "}
                      <Badge variant="default">v{ps.config_version}</Badge>
                      <div className="text-[11px] text-theme-muted">{ps.change_summary} · {new Date(ps.created_at).toLocaleString()}</div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setTab("factory")}
                    >
                      Restore in Factory Security
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {tab === "factory" && (
            <Card className="p-5 space-y-4">
              <h2 className="font-display text-lg font-bold uppercase text-rose-500">Platform Factory Settings</h2>
              <p className="text-xs text-theme-muted">
                Protected by recent authentication, MFA (when enabled), and explicit confirmation phrase.
              </p>
              <div className="grid sm:grid-cols-2 gap-3 max-w-2xl">
                <Input type="password" placeholder="Confirm Seller Password" value={factoryAuth.password} onChange={(e) => setFactoryAuth({ ...factoryAuth, password: e.target.value })} />
                {sellerUser?.mfa_enabled && (
                  <Input placeholder="6-digit MFA Code" value={factoryAuth.totp_code} onChange={(e) => setFactoryAuth({ ...factoryAuth, totp_code: e.target.value })} />
                )}
                <Input placeholder="Type RESET_PLATFORM_DEFAULTS" value={factoryAuth.confirm_phrase} onChange={(e) => setFactoryAuth({ ...factoryAuth, confirm_phrase: e.target.value })} />
              </div>
              <Button
                variant="danger"
                onClick={() =>
                  setConfirmState({
                    open: true,
                    title: "Restore Platform Default Configurations?",
                    description: "Resets GlobalConfig platform defaults cleanly without deleting customers or transactional records.",
                    confirmLabel: "Restore Defaults",
                    action: async () => {
                      await sellerFetch("/factory/reset-defaults", token, { method: "POST", body: JSON.stringify(factoryAuth) });
                      push({ title: "Platform Defaults Restored", variant: "success" });
                      loadAll(token);
                    },
                  })
                }
              >
                <Trash2 className="h-4 w-4" /> Restore Platform Defaults
              </Button>
            </Card>
          )}

          {tab === "audit" && (
            <Card className="p-5 space-y-3">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Seller Control Centre Audit Logs</h2>
              <div className="max-h-[540px] overflow-y-auto space-y-1.5 text-xs">
                {auditLogs.map((l) => (
                  <div key={l.id} className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2">
                    <div>
                      <span className="font-mono font-bold text-amber-500">{l.action}</span> ·{" "}
                      <span className="text-theme-primary">{l.entity_type} #{l.entity_id}</span>
                    </div>
                    <div className="text-theme-muted font-mono text-[11px]">
                      {new Date(l.created_at).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {tab === "health" && (
            <Card className="p-5 space-y-3">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
                <HeartPulse className="h-5 w-5 text-emerald-400" /> System Health
              </h2>
              <p className="text-xs text-theme-secondary">
                Active Customers: {overview?.active_customers ?? 0} · Active Subscriptions: {overview?.active_subscriptions ?? 0} · Seller MFA:{" "}
                {sellerUser?.mfa_enabled ? "Enabled" : "Recommended"}
              </p>
            </Card>
          )}

          {tab === "notifications" && (
            <div className="space-y-5">
              <Card className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-bold text-theme-primary flex items-center gap-2">
                    <Bell className="h-5 w-5 seller-accent-text" /> Buyer Inquiries &amp; Trial Activation Requests
                    {inquiries.new_count > 0 && (
                      <span className="seller-accent-solid rounded-full px-2 py-0.5 font-mono text-xs font-bold">
                        {inquiries.new_count} New
                      </span>
                    )}
                  </h2>
                  <Button size="sm" variant="outline" onClick={() => loadAll(token)}>
                    <RefreshCw className="h-3.5 w-3.5" /> Refresh Inbox
                  </Button>
                </div>

                {inquiries.items.length === 0 ? (
                  <p className="py-6 text-center text-xs text-theme-muted">
                    No incoming inquiry or trial requests submitted from `/buyers` yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {inquiries.items.map((inq: any) => (
                      <div key={inq.id} className="surface-inset rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold seller-accent-text">{inq.reference_id}</span>
                            <StatusPill status={inq.status === "new" ? "pending" : inq.status === "provisioned" ? "approved" : inq.status} />
                            <span className="text-theme-muted">{inq.created_at ? new Date(inq.created_at).toLocaleString() : ""}</span>
                          </div>
                          <div className="text-sm font-semibold text-theme-primary">
                            {inq.organisation_name} · <span className="font-normal text-theme-secondary">{inq.full_name} ({inq.email})</span>
                          </div>
                          <div className="text-theme-secondary">
                            Requested Plan: <strong className="font-mono">{inq.interested_package || "Custom"}</strong> ({inq.organisation_type})
                          </div>
                          {inq.notes && <div className="text-theme-muted italic">"{inq.notes}"</div>}
                        </div>

                        <div className="flex flex-wrap gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={async () => {
                              const matchedEd = editions.find((e) => e.code === inq.interested_package)?.code || editions[0]?.code || "starter";
                              const trialDays = editions.find((e) => e.code === matchedEd)?.trial_days || 14;
                              const slugBase = String(inq.organisation_name || "club")
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, "_")
                                .replace(/^_|_$/g, "")
                                .slice(0, 16) || "club";
                              setNewCustomer({
                                name: inq.organisation_name,
                                org_type: inq.organisation_type || "local_organiser",
                                contact_email: inq.email,
                                admin_full_name: inq.full_name,
                                admin_username: `${slugBase}_admin`,
                                admin_password: "ChangeMe@2026",
                                edition_code: matchedEd,
                                billing_cycle: "trial",
                                duration_days: trialDays > 0 ? trialDays : 14,
                              });
                              await sellerFetch(`/inquiries/${inq.id}`, token, {
                                method: "PATCH",
                                body: JSON.stringify({ status: "contacted" }),
                              });
                              setShowCreateCustomerModal(true);
                              setTab("customers");
                              loadAll(token);
                              push({
                                title: "Pre-filled Provisioning Form",
                                description: `Review & click Create Organisation for ${inq.organisation_name}`,
                                variant: "success",
                              });
                            }}
                          >
                            Provision Trial / Org
                          </Button>
                          {inq.status !== "provisioned" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                await sellerFetch(`/inquiries/${inq.id}`, token, {
                                  method: "PATCH",
                                  body: JSON.stringify({ status: "provisioned" }),
                                });
                                push({ title: `${inq.reference_id} Marked Provisioned`, variant: "success" });
                                loadAll(token);
                              }}
                            >
                              Mark Done
                            </Button>
                          )}
                          {inq.status !== "dismissed" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={async () => {
                                await sellerFetch(`/inquiries/${inq.id}`, token, {
                                  method: "PATCH",
                                  body: JSON.stringify({ status: "dismissed" }),
                                });
                                loadAll(token);
                              }}
                            >
                              Dismiss
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-theme-primary">Transactional Email Transport</h3>
                    <div className="text-xs text-theme-muted mt-0.5">
                      Active Mode: <strong className="uppercase text-sky-500">{emailStatus?.transport_mode || "local_log"}</strong> · Sender:{" "}
                      <span className="font-mono">{emailStatus?.email_from || "default"}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      className="w-56"
                      placeholder="Test recipient email"
                      type="email"
                      value={testEmailTo}
                      onChange={(e) => setTestEmailTo(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        if (!testEmailTo.trim()) return;
                        try {
                          const res = await sellerFetch("/email-status/test", token, {
                            method: "POST",
                            body: JSON.stringify({ to_email: testEmailTo.trim() }),
                          });
                          push({
                            title: `Email ${res.status || "dispatched"} (${res.mode})`,
                            description: res.detail || `Sent to ${testEmailTo.trim()}`,
                            variant: res.status === "failed" ? "error" : "success",
                          });
                          loadAll(token);
                        } catch (err: any) {
                          push({ title: "Email test failed", description: err.message, variant: "error" });
                        }
                      }}
                    >
                      Send Test Email
                    </Button>
                  </div>
                </div>
                {(emailStatus?.recent_emails?.length ?? 0) > 0 && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {(emailStatus?.recent_emails || []).slice(0, 8).map((m: any, idx: number) => (
                      <div key={idx} className="surface-inset rounded-lg px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span className="truncate font-medium text-theme-primary">{m.subject} → {m.to}</span>
                        <span className="font-mono text-[11px] uppercase text-theme-muted">{m.mode} · {m.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5 space-y-2">
                <h3 className="font-display text-base font-bold text-theme-primary">Security &amp; Audit Events</h3>
                <div className="text-xs text-theme-muted">
                  Recent administrative and security events are mirrored in Operations → Audit Logs ({auditLogs.length} loaded).
                </div>
              </Card>
            </div>
          )}

          {tab === "account" && (
            <Card className="p-5 space-y-4">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Seller Profile &amp; MFA Security</h2>
              <div className="text-xs text-theme-secondary">
                Signed in as <strong>{sellerUser?.full_name}</strong> ({sellerUser?.email})
              </div>
              {sellerUser?.mfa_enabled ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-500 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" /> TOTP MFA is active on your Seller account.
                  </div>

                  {recoveryCodes.length > 0 && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                      <div className="font-bold text-theme-primary">Save Your Backup Recovery Codes Now (shown once):</div>
                      <div className="mt-1 font-mono text-theme-primary">{recoveryCodes.join("  ·  ")}</div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="surface-inset rounded-xl p-4 space-y-2.5 text-xs">
                      <div className="font-bold uppercase tracking-wider text-theme-primary">Regenerate Recovery Codes</div>
                      <p className="text-theme-muted">
                        Issues 8 fresh single-use backup codes and invalidates any previous unused codes.
                      </p>
                      <Input
                        placeholder="Current Seller Password"
                        type="password"
                        value={mfaRegenPw}
                        onChange={(e) => setMfaRegenPw(e.target.value)}
                      />
                      <Input
                        placeholder="6-digit Authenticator Code"
                        value={mfaRegenCode}
                        onChange={(e) => setMfaRegenCode(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={mfaBusy}
                        onClick={async () => {
                          setMfaBusy(true);
                          try {
                            const r = await sellerFetch("/auth/mfa/recovery-codes/regenerate", token, {
                              method: "POST",
                              body: JSON.stringify({ password: mfaRegenPw, code: mfaRegenCode }),
                            });
                            setRecoveryCodes(r.recovery_codes || []);
                            setMfaRegenPw("");
                            setMfaRegenCode("");
                            push({ title: "Recovery Codes Regenerated", variant: "success" });
                          } catch (err: any) {
                            push({ title: "Regeneration Failed", description: err.message, variant: "error" });
                          } finally {
                            setMfaBusy(false);
                          }
                        }}
                      >
                        Regenerate Recovery Codes
                      </Button>
                    </div>

                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 space-y-2.5 text-xs">
                      <div className="font-bold uppercase tracking-wider text-rose-500">Disable TOTP MFA</div>
                      <p className="text-theme-muted">
                        Requires your password plus a live 6-digit authenticator code (or one recovery code).
                      </p>
                      <Input
                        placeholder="Current Seller Password"
                        type="password"
                        value={mfaDisablePw}
                        onChange={(e) => setMfaDisablePw(e.target.value)}
                      />
                      <Input
                        placeholder="6-digit Code or Recovery Code"
                        value={mfaDisableCode}
                        onChange={(e) => setMfaDisableCode(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={mfaBusy}
                        onClick={async () => {
                          setMfaBusy(true);
                          try {
                            await sellerFetch("/auth/mfa/disable", token, {
                              method: "POST",
                              body: JSON.stringify({ password: mfaDisablePw, code: mfaDisableCode }),
                            });
                            setMfaDisablePw("");
                            setMfaDisableCode("");
                            setRecoveryCodes([]);
                            await loadAll(token!);
                            push({ title: "Seller MFA Disabled", variant: "info" });
                          } catch (err: any) {
                            push({ title: "Could Not Disable MFA", description: err.message, variant: "error" });
                          } finally {
                            setMfaBusy(false);
                          }
                        }}
                      >
                        Disable MFA
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 max-w-lg">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      const res = await sellerFetch("/auth/mfa/setup", token, { method: "POST" });
                      setMfaSetup(res);
                    }}
                  >
                    <KeyRound className="h-4 w-4" /> Configure TOTP MFA
                  </Button>
                  {mfaSetup && (
                    <div className="surface-inset rounded-xl p-4 space-y-3 text-xs">
                      <p className="text-theme-secondary">
                        Scan the QR code below using Google Authenticator, Authy, Microsoft Authenticator, or Apple Passwords (or enter the Secret key manually) to get your 6-digit code.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-4 items-start">
                        {mfaSetup.qr_data_uri && (
                          <img
                            src={mfaSetup.qr_data_uri}
                            alt="TOTP MFA QR Code"
                            className="h-36 w-36 rounded-lg bg-white p-2 border border-[var(--border-color)] shrink-0"
                          />
                        )}
                        <div className="space-y-1.5 min-w-0">
                          <div>
                            Secret: <code className="font-mono text-sky-500 break-all">{mfaSetup.secret}</code>
                          </div>
                          <div className="break-all text-[10px] text-theme-muted">{mfaSetup.otpauth_uri}</div>
                        </div>
                      </div>
                      <Input placeholder="Current Seller Password" type="password" value={mfaConfirmPw} onChange={(e) => setMfaConfirmPw(e.target.value)} />
                      <Input placeholder="6-digit Authenticator Code" value={mfaConfirmCode} onChange={(e) => setMfaConfirmCode(e.target.value)} />
                      <Button
                        size="sm"
                        variant="gold"
                        onClick={async () => {
                          try {
                            const r = await sellerFetch("/auth/mfa/confirm", token, {
                              method: "POST",
                              body: JSON.stringify({ secret: mfaSetup.secret, code: mfaConfirmCode, password: mfaConfirmPw }),
                            });
                            setRecoveryCodes(r.recovery_codes || []);
                            setMfaSetup(null);
                            setMfaConfirmCode("");
                            setMfaConfirmPw("");
                            loadAll(token);
                            push({ title: "Seller MFA Activated!", variant: "success" });
                          } catch (err: any) {
                            push({ title: "MFA Setup Failed", description: err.message, variant: "error" });
                          }
                        }}
                      >
                        Enable MFA
                      </Button>
                    </div>
                  )}
                  {recoveryCodes.length > 0 && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                      <div className="font-bold">Save Recovery Codes Now:</div>
                      <div className="mt-1 font-mono">{recoveryCodes.join("  ·  ")}</div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}

          {tab === "theme" && (
            <Card className="p-5 space-y-5 max-w-2xl">
              <div>
                <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Seller Control Centre Appearance</h2>
                <p className="text-xs text-theme-muted mt-1">
                  Personalised strictly for the Seller Portal. Does not alter any customer organisation's theme or platform branding.
                </p>
              </div>
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-theme-secondary">Color Mode</div>
                <div className="flex flex-wrap gap-2">
                  {(["dark", "light", "system"] as SellerThemeMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSellerThemeMode(m)}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold capitalize transition-colors ${
                        sellerThemeMode === m
                          ? "seller-accent-solid shadow-sm"
                          : "border border-[var(--border-color)] bg-[var(--bg-surface-2)] text-theme-primary hover:opacity-85"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-theme-secondary">Accent Color</div>
                <div className="flex flex-wrap gap-2">
                  {(["amber", "sky", "emerald", "violet"] as SellerAccentColor[]).map((ac) => (
                    <button
                      key={ac}
                      type="button"
                      onClick={() => setSellerAccent(ac)}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold capitalize transition-colors ${
                        sellerAccent === ac
                          ? "seller-accent-solid shadow-sm"
                          : "border border-[var(--border-color)] bg-[var(--bg-surface-2)] text-theme-primary hover:opacity-85"
                      }`}
                    >
                      {ac}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-theme-secondary">Sidebar Surface</div>
                <div className="flex flex-wrap gap-2">
                  {(["surface", "obsidian", "slate"] as SellerSidebarStyle[]).map((sb) => (
                    <button
                      key={sb}
                      type="button"
                      onClick={() => setSidebarStyle(sb)}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold capitalize transition-colors ${
                        sidebarStyle === sb
                          ? "seller-accent-solid shadow-sm"
                          : "border border-[var(--border-color)] bg-[var(--bg-surface-2)] text-theme-primary hover:opacity-85"
                      }`}
                    >
                      {sb}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pt-2">
                <Button size="sm" variant="ghost" onClick={resetSellerTheme}>
                  Reset Seller Theme Defaults
                </Button>
              </div>
            </Card>
          )}
        </main>
      </div>

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        onCancel={() => setConfirmState({ open: false, title: "", description: "", confirmLabel: "Confirm", action: null })}
        onConfirm={async () => {
          const act = confirmState.action;
          setConfirmState({ open: false, title: "", description: "", confirmLabel: "Confirm", action: null });
          if (act) {
            try {
              await act();
            } catch (err: any) {
              push({ title: "Action Failed", description: err.message, variant: "error" });
            }
          }
        }}
      />
    </div>
  );
}
