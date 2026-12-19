import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CreditCard,
  Download,
  GitCompare,
  KeyRound,
  Lock,
  Plus,
  Rocket,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Sliders,
  Trash2,
  Upload,
  User as UserIcon,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { openRazorpayCheckout } from "@/lib/razorpay";
import { analyzeCart, evaluateAddonToggle } from "@/lib/smartCart";
import { formatINR } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useToastStore } from "@/stores/useToastStore";
import { Badge, Button, Card, Input } from "@/components/ui/Primitives";
import type { ConfigurationSnapshotSummary, InterfaceMode } from "@/types";

export function SettingsPage() {
  const { user, hasRole, fetchMe } = useAuthStore();
  const { entitlements, interfaceMode, setInterfaceMode, fetchEntitlements } = useEntitlementStore();
  const { push } = useToastStore();
  const isAdmin = hasRole("super_admin", "org_admin", "tournament_admin", "operator");
  const isOrgAdmin = hasRole("super_admin", "org_admin");

  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<"profile" | "basic" | "advanced" | "snapshots" | "billing" | "factory">(() => {
    const reqTab = searchParams.get("tab");
    if (reqTab === "billing" && isOrgAdmin) return "billing";
    if (reqTab === "factory" && isOrgAdmin) return "factory";
    if ((reqTab === "basic" || reqTab === "advanced" || reqTab === "snapshots") && isAdmin) return reqTab;
    return isAdmin ? "basic" : "profile";
  });

  const selectTab = (nextTab: "profile" | "basic" | "advanced" | "snapshots" | "billing" | "factory") => {
    setTab(nextTab);
    setSearchParams({ tab: nextTab }, { replace: true });
  };

  useEffect(() => {
    const reqTab = searchParams.get("tab");
    if (reqTab === "billing" && isOrgAdmin) {
      setTab("billing");
    } else if (reqTab === "factory" && isOrgAdmin) {
      setTab("factory");
    } else if ((reqTab === "basic" || reqTab === "advanced" || reqTab === "snapshots") && isAdmin) {
      setTab(reqTab);
    } else if (reqTab === "profile") {
      setTab("profile");
    } else if (!isAdmin) {
      setTab("profile");
    }
  }, [isAdmin, isOrgAdmin, searchParams]);

  const { data: settingsData, refetch: refetchSettings } = useQuery({
    queryKey: ["customer-settings"],
    queryFn: () => apiFetch<any>("/settings"),
    enabled: !!user && isAdmin,
  });

  const { data: paymentCfg } = useQuery({
    queryKey: ["payments-config"],
    queryFn: () => apiFetch<any>("/payments/config"),
    enabled: !!user && isOrgAdmin,
  });

  const { data: publicCatalogue } = useQuery({
    queryKey: ["billing-public-catalogue"],
    queryFn: () => apiFetch<any>("/public/catalogue"),
    enabled: !!user && isOrgAdmin,
  });

  const { data: billingHistory = [], refetch: refetchBillingHistory } = useQuery({
    queryKey: ["org-payment-history"],
    queryFn: () => apiFetch<any[]>("/payments/history"),
    enabled: !!user && isOrgAdmin,
  });
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [cartEditionCode, setCartEditionCode] = useState<string | null>(null);
  const [cartAddonCodes, setCartAddonCodes] = useState<string[]>([]);

  const activeAddonCodes = (entitlements?.active_addons || []).map((a: any) =>
    typeof a === "string" ? a : a.code
  );

  const cart = analyzeCart({
    editions: publicCatalogue?.editions || [],
    addons: publicCatalogue?.addons || [],
    features: publicCatalogue?.features || [],
    cartEditionCode,
    cartAddonCodes,
    billingCycle,
    activeFeatures: entitlements?.enabled_features || [],
    activeAddonCodes,
    requireEdition: false,
  });

  useEffect(() => {
    const pStatus = searchParams.get("payment_status");
    const prov = searchParams.get("provider");
    const txn = searchParams.get("txn");
    const sessId = searchParams.get("session_id");
    if (pStatus === "success" && prov === "stripe" && txn) {
      setTab("billing");
      apiFetch("/payments/checkout/verify", {
        method: "POST",
        body: JSON.stringify({ transaction_uid: txn, provider: "stripe", stripe_session_id: sessId }),
      })
        .then(() => {
          fetchEntitlements();
          refetchBillingHistory();
          push({ title: "Plan & Entitlements Updated!", variant: "success" });
        })
        .catch((err: any) => {
          push({ title: "Payment Verification Failed", description: err.message, variant: "error" });
        })
        .finally(() => {
          searchParams.delete("payment_status");
          searchParams.delete("provider");
          searchParams.delete("txn");
          searchParams.delete("session_id");
          setSearchParams(searchParams, { replace: true });
        });
    }
  }, [searchParams]);

  // Personal Profile & Password state (all roles)
  const [profileForm, setProfileForm] = useState({
    full_name: user?.full_name || "",
    phone: user?.phone || "",
    locale: user?.locale || "en-IN",
    timezone: user?.timezone || "Asia/Kolkata",
  });
  const [profileSaving, setProfileSaving] = useState(false);

  const [pwForm, setPwForm] = useState({
    current_password: "",
    new_password: "",
    confirm_password: "",
  });
  const [pwSaving, setPwSaving] = useState(false);

  const [forgotResetRequested, setForgotResetRequested] = useState(false);
  const [forgotResetToken, setForgotResetToken] = useState("");
  const [forgotNewPassword, setForgotNewPassword] = useState("");
  const [forgotBusy, setForgotBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    setProfileForm({
      full_name: user.full_name || "",
      phone: user.phone || "",
      locale: user.locale || "en-IN",
      timezone: user.timezone || "Asia/Kolkata",
    });
  }, [user?.id, user?.full_name, user?.phone, user?.locale, user?.timezone]);

  const { data: snapshots = [], refetch: refetchSnapshots } = useQuery({
    queryKey: ["customer-snapshots"],
    queryFn: () => apiFetch<ConfigurationSnapshotSummary[]>("/snapshots"),
    enabled: !!user && isAdmin,
  });

  // Basic form state
  const [basicForm, setBasicForm] = useState({
    org_name: "",
    org_type: "local_organiser",
    location: "",
    contact_email: "",
    contact_phone: "",
    language: "en-IN",
    timezone: "Asia/Kolkata",
    overs_per_innings: 20,
  });

  // Advanced form state
  const [advForm, setAdvForm] = useState({
    bid_increment_strategy: "tiered",
    commentary_style: "standard",
    broadcast_resolution: "1080p",
    export_format: "csv",
  });

  // Snapshots state
  const [snapName, setSnapName] = useState("");
  const [snapDesc, setSnapDesc] = useState("");
  const [compareResult, setCompareResult] = useState<any>(null);
  const [restorePreview, setRestorePreview] = useState<any>(null);
  const [restoreUid, setRestoreUid] = useState<string | null>(null);
  const [restorePassword, setRestorePassword] = useState("");
  const [importName, setImportName] = useState("");
  const [importJson, setImportJson] = useState("");

  // Customer Factory Settings state
  const [factoryPassword, setFactoryPassword] = useState("");
  const [factoryToken, setFactoryToken] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [resetPhrase, setResetPhrase] = useState("");

  useEffect(() => {
    if (!settingsData) return;
    const o = settingsData.organisation || {};
    const b = settingsData.basic_settings || {};
    const u = settingsData.user_preference || {};
    const a = settingsData.advanced_settings || {};
    setBasicForm({
      org_name: o.name || "",
      org_type: o.org_type || "local_organiser",
      location: o.location || "",
      contact_email: o.contact_email || "",
      contact_phone: o.contact_phone || "",
      language: u.locale || b.language || "en-IN",
      timezone: u.timezone || b.timezone || "Asia/Kolkata",
      overs_per_innings: b.basic_scoring?.overs_per_innings ?? 20,
    });
    setAdvForm({
      bid_increment_strategy: a.auction_rules?.strategy || "tiered",
      commentary_style: a.commentary_config?.style || "standard",
      broadcast_resolution: a.broadcast_settings?.resolution || "1080p",
      export_format: a.export_preferences?.format || "csv",
    });
  }, [settingsData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      await apiFetch("/auth/me", {
        method: "PATCH",
        body: JSON.stringify({
          full_name: profileForm.full_name,
          phone: profileForm.phone || null,
          locale: profileForm.locale || "en-IN",
          timezone: profileForm.timezone || "Asia/Kolkata",
        }),
      });
      await fetchMe();
      push({ title: "Personal profile updated", variant: "success" });
    } catch (err: any) {
      push({ title: "Profile update failed", description: err.message, variant: "error" });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwForm.new_password !== pwForm.confirm_password) {
      push({ title: "Passwords do not match", description: "New password and confirmation must match.", variant: "error" });
      return;
    }
    setPwSaving(true);
    try {
      await apiFetch("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: pwForm.current_password,
          new_password: pwForm.new_password,
        }),
      });
      setPwForm({ current_password: "", new_password: "", confirm_password: "" });
      push({ title: "Password updated", description: "Other active sessions have been revoked for security.", variant: "success" });
    } catch (err: any) {
      push({ title: "Password change failed", description: err.message, variant: "error" });
    } finally {
      setPwSaving(false);
    }
  };

  const handleRequestForgotReset = async () => {
    if (!user?.email) return;
    setForgotBusy(true);
    try {
      const res = await apiFetch<{ message: string; reset_token?: string }>("/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email: user.email }),
      });
      setForgotResetRequested(true);
      if (res.reset_token) setForgotResetToken(res.reset_token);
      push({ title: "Password reset initiated", description: res.message, variant: "info" });
    } catch (err: any) {
      push({ title: "Reset request failed", description: err.message, variant: "error" });
    } finally {
      setForgotBusy(false);
    }
  };

  const handleConfirmForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotBusy(true);
    try {
      await apiFetch("/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token: forgotResetToken, new_password: forgotNewPassword }),
      });
      setForgotResetRequested(false);
      setForgotResetToken("");
      setForgotNewPassword("");
      push({ title: "Password reset completed", description: "You can sign in with your new password.", variant: "success" });
    } catch (err: any) {
      push({ title: "Reset confirmation failed", description: err.message, variant: "error" });
    } finally {
      setForgotBusy(false);
    }
  };

  const handleSelectEditionInCart = (ed: any) => {
    if (cartEditionCode === ed.code) {
      setCartEditionCode(null);
      push({ title: "Removed Plan from Cart", description: ed.name, variant: "info" });
      return;
    }
    const prevEd = (publicCatalogue?.editions || []).find((e: any) => e.code === cartEditionCode);
    setCartEditionCode(ed.code);
    if (prevEd) {
      push({
        title: "Plan Replaced in Cart",
        description: `Replaced ${prevEd.name} with ${ed.name} (one base plan per checkout).`,
        variant: "info",
      });
    } else {
      const isCurrent = entitlements?.edition?.code === ed.code;
      push({
        title: isCurrent ? "Renewal Added to Cart" : "Plan Added to Cart",
        description: `${ed.name} added (${billingCycle}).`,
        variant: "success",
      });
    }
  };

  const handleToggleAddonInCart = (addon: any) => {
    const attempt = evaluateAddonToggle({
      addon,
      editions: publicCatalogue?.editions || [],
      addons: publicCatalogue?.addons || [],
      features: publicCatalogue?.features || [],
      cartEditionCode,
      cartAddonCodes,
      activeFeatures: entitlements?.enabled_features || [],
      activeAddonCodes,
      requireEdition: false,
    });
    if (attempt.notice) {
      push(attempt.notice);
    }
    if (attempt.accepted) {
      setCartAddonCodes(attempt.nextAddonCodes);
    }
  };

  const handleCartCheckout = async (provider: "razorpay" | "stripe") => {
    if (!cart.canCheckout) return;
    setCheckoutBusy(true);
    const summaryLabel = [
      cart.edition?.name,
      ...cart.addonItems.map((a) => a.addon.name),
    ]
      .filter(Boolean)
      .join(" + ");
    try {
      const order = await apiFetch<any>("/payments/cart/checkout/create", {
        method: "POST",
        body: JSON.stringify({
          edition_code: cartEditionCode,
          addon_codes: cartAddonCodes,
          billing_cycle: billingCycle,
          provider,
        }),
      });
      if (provider === "stripe" && order.checkout_url) {
        window.location.href = order.checkout_url;
        return;
      }
      if (provider === "razorpay") {
        await openRazorpayCheckout({
          keyId: order.razorpay_key_id,
          orderId: order.razorpay_order_id,
          amountPaise: order.amount_paise,
          description: `${summaryLabel} (${billingCycle})`,
          prefillName: user?.full_name,
          prefillEmail: user?.email,
          onSuccess: async (rzpPayload) => {
            await apiFetch("/payments/checkout/verify", {
              method: "POST",
              body: JSON.stringify({
                transaction_uid: order.transaction_uid,
                provider: "razorpay",
                ...rzpPayload,
              }),
            });
            setCartEditionCode(null);
            setCartAddonCodes([]);
            await fetchEntitlements();
            await refetchBillingHistory();
            push({ title: "Cart Payment Verified & Entitlements Updated!", variant: "success" });
          },
          onError: (msg) => push({ title: "Checkout Notice", description: msg, variant: "info" }),
        });
      }
    } catch (err: any) {
      push({ title: "Checkout Failed", description: err.message, variant: "error" });
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleSaveBasic = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/settings/basic", {
        method: "PUT",
        body: JSON.stringify({
          org_name: basicForm.org_name,
          org_type: basicForm.org_type,
          location: basicForm.location,
          contact_email: basicForm.contact_email,
          contact_phone: basicForm.contact_phone,
          language: basicForm.language,
          timezone: basicForm.timezone,
          basic_scoring: { overs_per_innings: Number(basicForm.overs_per_innings) || 20 },
        }),
      });
      push({ title: "Basic settings saved", variant: "success" });
      refetchSettings();
    } catch (err: any) {
      push({ title: "Save failed", description: err.message, variant: "error" });
    }
  };

  const handleSaveAdvanced = async (e: React.FormEvent) => {
    e.preventDefault();
    const enabled = new Set(entitlements?.enabled_features || []);
    const body: Record<string, any> = {
      auction_rules: { strategy: advForm.bid_increment_strategy },
      export_preferences: { format: advForm.export_format },
    };
    if (enabled.has("commentary")) body.commentary_config = { style: advForm.commentary_style };
    if (enabled.has("broadcast_studio")) body.broadcast_settings = { resolution: advForm.broadcast_resolution };
    try {
      await apiFetch("/settings/advanced", { method: "PUT", body: JSON.stringify(body) });
      push({ title: "Advanced settings saved", variant: "success" });
      refetchSettings();
    } catch (err: any) {
      push({ title: "Advanced save blocked", description: err.message, variant: "error" });
    }
  };

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapName.trim()) return;
    try {
      await apiFetch("/snapshots", {
        method: "POST",
        body: JSON.stringify({ name: snapName.trim(), description: snapDesc.trim() || undefined }),
      });
      setSnapName("");
      setSnapDesc("");
      push({ title: "Configuration snapshot created", variant: "success" });
      refetchSnapshots();
    } catch (err: any) {
      push({ title: "Snapshot creation failed", description: err.message, variant: "error" });
    }
  };

  const handleCompareLive = async (uid: string) => {
    try {
      const res = await apiFetch(`/snapshots/${uid}/compare/live`);
      setCompareResult(res);
    } catch (err: any) {
      push({ title: "Compare failed", description: err.message, variant: "error" });
    }
  };

  const handlePreviewRestore = async (uid: string) => {
    try {
      const res = await apiFetch(`/snapshots/${uid}/preview-restore`);
      setRestorePreview(res);
      setRestoreUid(uid);
    } catch (err: any) {
      push({ title: "Preview failed", description: err.message, variant: "error" });
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreUid || !restorePassword) return;
    try {
      const res = await apiFetch(`/snapshots/${restoreUid}/restore`, {
        method: "POST",
        body: JSON.stringify({ password: restorePassword, confirm: true }),
      });
      push({
        title: "Snapshot restored",
        description: `${res.changes_applied} setting(s) updated. Pre-restore snapshot captured automatically.`,
        variant: "success",
      });
      setRestorePreview(null);
      setRestoreUid(null);
      setRestorePassword("");
      refetchSettings();
      refetchSnapshots();
    } catch (err: any) {
      push({ title: "Restore failed", description: err.message, variant: "error" });
    }
  };

  const handleExportSnapshot = async (uid: string) => {
    try {
      const data = await apiFetch(`/snapshots/${uid}/export`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cricpulse-snapshot-${uid.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      push({ title: "Export failed", description: err.message, variant: "error" });
    }
  };

  const handleImportSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed = JSON.parse(importJson);
      const dataObj = parsed.data_json ? parsed.data_json : parsed;
      await apiFetch("/snapshots/import", {
        method: "POST",
        body: JSON.stringify({ name: importName || parsed.name || "Imported Config", data_json: dataObj }),
      });
      setImportName("");
      setImportJson("");
      push({ title: "Snapshot imported", description: "Preview it before restoring.", variant: "success" });
      refetchSnapshots();
    } catch (err: any) {
      push({ title: "Import rejected", description: err.message, variant: "error" });
    }
  };

  const handleUnlockFactory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ factory_token: string }>("/settings/factory/unlock", {
        method: "POST",
        body: JSON.stringify({ password: factoryPassword }),
      });
      setFactoryToken(res.factory_token);
      const diag = await apiFetch("/settings/factory/diagnostics", {
        headers: { "X-Factory-Token": res.factory_token },
      });
      setDiagnostics(diag);
      push({ title: "Customer Factory Settings unlocked", variant: "success" });
    } catch (err: any) {
      push({ title: "Factory unlock denied", description: err.message, variant: "error" });
    }
  };

  const handleFactoryReset = async () => {
    try {
      const res = await apiFetch("/settings/factory/reset-config", {
        method: "POST",
        headers: factoryToken ? { "X-Factory-Token": factoryToken } : {},
        body: JSON.stringify({ password: factoryPassword, confirm_phrase: resetPhrase }),
      });
      push({ title: "Configuration Reset Complete", description: res.message, variant: "success" });
      setResetPhrase("");
      refetchSettings();
      refetchSnapshots();
      fetchEntitlements();
    } catch (err: any) {
      push({ title: "Reset failed", description: err.message, variant: "error" });
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary flex items-center gap-2">
            {isAdmin ? <Settings className="h-6 w-6 text-sky-400" /> : <UserIcon className="h-6 w-6 text-sky-400" />}
            {isAdmin ? "Workspace & Settings" : "My Profile & Account Security"}
          </h1>
          <p className="text-xs text-theme-muted">
            {isAdmin ? (
              <>
                Edition: <strong className="text-sky-400">{entitlements?.edition?.name || "Active Plan"}</strong> · Status:{" "}
                <span className="uppercase">{entitlements?.subscription_status || "active"}</span>
              </>
            ) : (
              <>
                Signed in as <strong className="text-theme-primary">{user?.full_name}</strong> · Role:{" "}
                <span className="text-sky-500">{user?.role_display_name}</span>
              </>
            )}
          </p>
        </div>
        {isAdmin && (
          <Link to="/onboarding">
            <Button variant="outline" size="sm">
              <Rocket className="h-4 w-4" /> Setup Wizard
            </Button>
          </Link>
        )}
      </div>

      {/* Mode Switcher Card (Organisers / Admins) */}
      {isAdmin && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-theme-muted flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-emerald-400" /> Interface Experience Mode
              </div>
              <p className="text-xs text-theme-secondary mt-1">
                Controls navigation and screen complexity only. Your commercial edition &amp; role permissions remain enforced by the server.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["simple", "advanced", "professional"] as InterfaceMode[]).map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={interfaceMode === m ? "primary" : "outline"}
                  onClick={() => setInterfaceMode(m, false)}
                >
                  <span className="capitalize">{m}</span>
                </Button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Usage & Limits Overview (Organisers / Admins) */}
      {isAdmin && entitlements && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Active Tournaments", key: "active_tournaments", maxKey: "max_active_tournaments" },
            { label: "Teams (Max/Tourn)", key: "max_teams_in_any_tournament", maxKey: "max_teams_per_tournament" },
            { label: "Players (Max/Tourn)", key: "max_players_in_any_tournament", maxKey: "max_players_per_tournament" },
            { label: "Org Users", key: "users", maxKey: "max_users" },
          ].map((item) => {
            const cur = entitlements.usage?.[item.key] ?? 0;
            const lim = entitlements.limits?.[item.maxKey] ?? 0;
            return (
              <Card key={item.key} className="p-3">
                <div className="text-[11px] uppercase tracking-wider text-theme-muted">{item.label}</div>
                <div className="font-mono text-lg font-bold text-theme-primary mt-1">
                  {cur} / {lim < 0 ? "∞" : lim}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--border-color)] pb-2">
        <Button size="sm" variant={tab === "profile" ? "primary" : "ghost"} onClick={() => selectTab("profile")}>
          <UserIcon className="h-3.5 w-3.5" /> My Profile &amp; Security
        </Button>
        {isAdmin && (
          <>
            <Button size="sm" variant={tab === "basic" ? "primary" : "ghost"} onClick={() => selectTab("basic")}>
              Basic Settings
            </Button>
            <Button size="sm" variant={tab === "advanced" ? "primary" : "ghost"} onClick={() => selectTab("advanced")}>
              Advanced Settings
            </Button>
            <Button size="sm" variant={tab === "snapshots" ? "primary" : "ghost"} onClick={() => selectTab("snapshots")}>
              <Archive className="h-3.5 w-3.5" /> Configuration Snapshots
            </Button>
          </>
        )}
        {isOrgAdmin && (
          <>
            <Button size="sm" variant={tab === "billing" ? "primary" : "ghost"} onClick={() => selectTab("billing")}>
              <CreditCard className="h-3.5 w-3.5" /> Billing &amp; Plan
            </Button>
            <Button size="sm" variant={tab === "factory" ? "primary" : "ghost"} onClick={() => selectTab("factory")}>
              <Lock className="h-3.5 w-3.5" /> Customer Factory Settings
            </Button>
          </>
        )}
      </div>

      {/* TAB 0: PERSONAL PROFILE & PASSWORD SECURITY (ALL ROLES) */}
      {tab === "profile" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
                <UserIcon className="h-4 w-4 text-sky-400" /> Personal Details
              </h2>
              <Badge variant="default">{user?.role_display_name}</Badge>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] p-3 text-xs">
              <div>
                <div className="text-theme-muted">Username</div>
                <div className="font-mono font-semibold text-theme-primary mt-0.5">{user?.username}</div>
              </div>
              <div>
                <div className="text-theme-muted">Registered Email</div>
                <div className="font-semibold text-theme-primary truncate mt-0.5">{user?.email}</div>
              </div>
              <div>
                <div className="text-theme-muted">Organisation</div>
                <div className="font-semibold text-theme-primary truncate mt-0.5">{user?.organisation_name || "CricPulse"}</div>
              </div>
              {user?.team_name && (
                <div>
                  <div className="text-theme-muted">Linked Franchise</div>
                  <div className="font-semibold text-sky-500 truncate mt-0.5">{user.team_name}</div>
                </div>
              )}
              {(user?.oauth_providers?.length ?? 0) > 0 && (
                <div>
                  <div className="text-theme-muted">Connected Sign-In</div>
                  <div className="font-semibold capitalize text-emerald-500 truncate mt-0.5">
                    {user?.oauth_providers?.join(", ")}
                  </div>
                </div>
              )}
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-theme-secondary mb-1">Full Name</label>
                <Input
                  value={profileForm.full_name}
                  onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                  required
                  minLength={2}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-theme-secondary mb-1">Phone Number</label>
                <Input
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  placeholder="+91 98XXXXXXXX"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-theme-secondary mb-1">Preferred Language</label>
                  <Input
                    value={profileForm.locale}
                    onChange={(e) => setProfileForm({ ...profileForm, locale: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-theme-secondary mb-1">Time Zone</label>
                  <Input
                    value={profileForm.timezone}
                    onChange={(e) => setProfileForm({ ...profileForm, timezone: e.target.value })}
                  />
                </div>
              </div>
              <Button type="submit" variant="primary" disabled={profileSaving}>
                {profileSaving ? "Saving..." : "Save Personal Profile"}
              </Button>
            </form>
          </Card>

          <Card className="p-6 space-y-5">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber-400" /> Password &amp; Recovery
            </h2>
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-theme-secondary mb-1">Current Password</label>
                <Input
                  type="password"
                  value={pwForm.current_password}
                  onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-theme-secondary mb-1">New Password</label>
                <Input
                  type="password"
                  value={pwForm.new_password}
                  onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
                  required
                  minLength={6}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-theme-secondary mb-1">Confirm New Password</label>
                <Input
                  type="password"
                  value={pwForm.confirm_password}
                  onChange={(e) => setPwForm({ ...pwForm, confirm_password: e.target.value })}
                  required
                  minLength={6}
                />
              </div>
              <Button type="submit" variant="primary" disabled={pwSaving}>
                {pwSaving ? "Updating Password..." : "Update Password"}
              </Button>
            </form>

            <div className="border-t border-[var(--border-color)] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-theme-primary">Forgot your current password?</div>
                  <div className="text-[11px] text-theme-muted">
                    Issue a one-time reset token for {user?.email} or open the recovery page.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={handleRequestForgotReset} disabled={forgotBusy}>
                    Send Reset Token
                  </Button>
                  <Link to="/forgot-password">
                    <Button type="button" size="sm" variant="ghost">
                      Reset Page
                    </Button>
                  </Link>
                </div>
              </div>

              {forgotResetRequested && (
                <form onSubmit={handleConfirmForgotReset} className="space-y-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] p-3">
                  <Input
                    placeholder="Paste Reset Token"
                    value={forgotResetToken}
                    onChange={(e) => setForgotResetToken(e.target.value)}
                    required
                  />
                  <Input
                    type="password"
                    placeholder="New Password (min 6 chars)"
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    required
                    minLength={6}
                  />
                  <Button type="submit" size="sm" variant="gold" disabled={forgotBusy}>
                    Confirm Password Reset
                  </Button>
                </form>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 1: BASIC SETTINGS (ADMIN ONLY) */}
      {isAdmin && tab === "basic" && (
        <Card className="p-6">
          <h2 className="font-display text-lg font-bold uppercase text-theme-primary mb-4">
            A. Basic Organisation &amp; Preferences
          </h2>
          <form onSubmit={handleSaveBasic} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Organisation Name</label>
              <Input
                value={basicForm.org_name}
                onChange={(e) => setBasicForm({ ...basicForm, org_name: e.target.value })}
                disabled={!isAdmin}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Organisation Type</label>
              <select
                className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-theme-primary"
                value={basicForm.org_type}
                onChange={(e) => setBasicForm({ ...basicForm, org_type: e.target.value })}
                disabled={!isAdmin}
              >
                <option value="village_club">Village Cricket Club</option>
                <option value="local_organiser">Local Tournament Organiser</option>
                <option value="school_college">School / College</option>
                <option value="academy">Cricket Academy</option>
                <option value="district_association">District Association</option>
                <option value="state_national">State / National Federation</option>
                <option value="commercial_league">Commercial / Pro League</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Location</label>
              <Input
                value={basicForm.location}
                onChange={(e) => setBasicForm({ ...basicForm, location: e.target.value })}
                disabled={!isAdmin}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Contact Email</label>
              <Input
                value={basicForm.contact_email}
                onChange={(e) => setBasicForm({ ...basicForm, contact_email: e.target.value })}
                disabled={!isAdmin}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Language</label>
              <Input
                value={basicForm.language}
                onChange={(e) => setBasicForm({ ...basicForm, language: e.target.value })}
                disabled={!isAdmin}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Time Zone</label>
              <Input
                value={basicForm.timezone}
                onChange={(e) => setBasicForm({ ...basicForm, timezone: e.target.value })}
                disabled={!isAdmin}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Default Match Overs</label>
              <Input
                type="number"
                value={basicForm.overs_per_innings}
                onChange={(e) => setBasicForm({ ...basicForm, overs_per_innings: Number(e.target.value) })}
                disabled={!isAdmin}
              />
            </div>
            {isAdmin && (
              <div className="md:col-span-2 pt-2">
                <Button type="submit" variant="primary">
                  Save Basic Settings
                </Button>
              </div>
            )}
          </form>
        </Card>
      )}

      {/* TAB 2: ADVANCED SETTINGS */}
      {tab === "advanced" && isAdmin && (
        <Card className="p-6 space-y-6">
          <div>
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary">
              B. Advanced Operational Settings
            </h2>
            <p className="text-xs text-theme-muted mt-1">
              Options below reflect your active commercial entitlements. Unavailable modules show their upgrade path.
            </p>
          </div>
          <form onSubmit={handleSaveAdvanced} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Auction Bid Strategy</label>
              <select
                className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-theme-primary"
                value={advForm.bid_increment_strategy}
                onChange={(e) => setAdvForm({ ...advForm, bid_increment_strategy: e.target.value })}
              >
                <option value="fixed">Fixed Minimum Increment</option>
                <option value="tiered">Tiered Dynamic Slabs</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-theme-secondary mb-1">Data Export Preference</label>
              <select
                className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-theme-primary"
                value={advForm.export_format}
                onChange={(e) => setAdvForm({ ...advForm, export_format: e.target.value })}
              >
                <option value="csv">Standard CSV (Sanitized)</option>
                <option value="json">Structured JSON</option>
              </select>
            </div>

            <div className="rounded-lg border border-[var(--border-color)] p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-theme-primary">Commentary Configuration</span>
                <Badge variant={entitlements?.enabled_features.includes("commentary") ? "sold" : "unsold"}>
                  {entitlements?.enabled_features.includes("commentary") ? "Entitled" : "Upgrade / Add-on"}
                </Badge>
              </div>
              {entitlements?.enabled_features.includes("commentary") ? (
                <select
                  className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-theme-primary"
                  value={advForm.commentary_style}
                  onChange={(e) => setAdvForm({ ...advForm, commentary_style: e.target.value })}
                >
                  <option value="standard">Concise Auto Commentary</option>
                  <option value="broadcast">Detailed Broadcast Desk</option>
                </select>
              ) : (
                <p className="text-xs text-theme-muted">
                  Requires the Commentary module or League Edition+.
                </p>
              )}
            </div>

            <div className="rounded-lg border border-[var(--border-color)] p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-theme-primary">Broadcast Studio Settings</span>
                <Badge variant={entitlements?.enabled_features.includes("broadcast_studio") ? "sold" : "unsold"}>
                  {entitlements?.enabled_features.includes("broadcast_studio") ? "Entitled" : "Upgrade / Add-on"}
                </Badge>
              </div>
              {entitlements?.enabled_features.includes("broadcast_studio") ? (
                <select
                  className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-theme-primary"
                  value={advForm.broadcast_resolution}
                  onChange={(e) => setAdvForm({ ...advForm, broadcast_resolution: e.target.value })}
                >
                  <option value="720p">720p LAN Stream</option>
                  <option value="1080p">1080p Full HD</option>
                </select>
              ) : (
                <p className="text-xs text-theme-muted">
                  Purchase Broadcast Studio Add-on or upgrade to Professional Edition.
                </p>
              )}
            </div>

            <div className="md:col-span-2">
              <Button type="submit" variant="primary">
                Save Advanced Settings
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* TAB 3: CONFIGURATION SNAPSHOTS */}
      {tab === "snapshots" && isAdmin && (
        <div className="space-y-4">
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-xs text-sky-200 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-sky-400" />
            <div>
              <strong>Configuration Snapshot vs Database Backup:</strong> A Configuration Snapshot saves organisation settings,
              branding, and tournament rule defaults (strictly excluding passwords, API keys, tokens, and seller commercial entitlements).
              It is NOT a full database backup of players, matches, or auction transactions.
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4">
              <h3 className="font-display text-sm font-bold uppercase text-theme-primary mb-3">
                Create Configuration Snapshot
              </h3>
              <form onSubmit={handleCreateSnapshot} className="space-y-3">
                <Input
                  placeholder="Snapshot name (e.g. Pre-Auction Rules v2)"
                  value={snapName}
                  onChange={(e) => setSnapName(e.target.value)}
                  required
                />
                <Input
                  placeholder="Description (optional)"
                  value={snapDesc}
                  onChange={(e) => setSnapDesc(e.target.value)}
                />
                <Button type="submit" variant="primary" size="sm">
                  Capture Snapshot
                </Button>
              </form>
            </Card>

            <Card className="p-4">
              <h3 className="font-display text-sm font-bold uppercase text-theme-primary mb-3">
                <Upload className="inline h-4 w-4 mr-1" /> Import Snapshot JSON
              </h3>
              <form onSubmit={handleImportSnapshot} className="space-y-2">
                <Input
                  placeholder="Name for imported snapshot"
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                />
                <textarea
                  className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] p-2 text-xs font-mono text-theme-primary"
                  rows={3}
                  placeholder='Paste exported JSON here {"schema_version":"1.0", ...}'
                  value={importJson}
                  onChange={(e) => setImportJson(e.target.value)}
                />
                <Button type="submit" variant="outline" size="sm">
                  Validate &amp; Import
                </Button>
              </form>
            </Card>
          </div>

          {compareResult && (
            <Card className="p-4 border-amber-500/40">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-bold text-theme-primary">
                  Diff: {compareResult.left.name} vs {compareResult.right_label}
                </h3>
                <Button size="sm" variant="ghost" onClick={() => setCompareResult(null)}>
                  Close
                </Button>
              </div>
              <p className="text-xs text-theme-muted mb-2">{compareResult.summary}</p>
              <div className="max-h-48 overflow-y-auto space-y-1 font-mono text-xs">
                {compareResult.diffs.length === 0 ? (
                  <div className="text-emerald-400">Identical configuration</div>
                ) : (
                  compareResult.diffs.map((d: any, i: number) => (
                    <div key={i} className="rounded bg-[var(--bg-surface-2)] px-2 py-1">
                      <span className="text-sky-400">{d.path}</span>: {JSON.stringify(d.before)} →{" "}
                      <span className="text-amber-300">{JSON.stringify(d.after)}</span>
                    </div>
                  ))
                )}
              </div>
            </Card>
          )}

          {restorePreview && restoreUid && (
            <Card className="p-4 border-rose-500/40 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-rose-300">
                  Confirm Restore: {restorePreview.snapshot.name}
                </h3>
                <Button size="sm" variant="ghost" onClick={() => setRestorePreview(null)}>
                  Cancel
                </Button>
              </div>
              <p className="text-xs text-theme-secondary">{restorePreview.impact_notice}</p>
              <div className="text-xs font-mono text-amber-300">{restorePreview.summary}</div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="password"
                  placeholder="Confirm your administrator password"
                  value={restorePassword}
                  onChange={(e) => setRestorePassword(e.target.value)}
                  className="max-w-xs"
                />
                <Button size="sm" variant="danger" onClick={handleConfirmRestore}>
                  <RotateCcw className="h-3.5 w-3.5" /> Capture Auto-Backup &amp; Restore
                </Button>
              </div>
            </Card>
          )}

          <Card className="p-4">
            <h3 className="font-display text-sm font-bold uppercase text-theme-primary mb-3">
              Snapshot History ({snapshots.length})
            </h3>
            <div className="space-y-2">
              {snapshots.map((s) => (
                <div
                  key={s.snapshot_uid}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-color)] p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-theme-primary">{s.name}</span>
                      <Badge variant="default">v{s.config_version}</Badge>
                      {s.is_auto_pre_restore && <Badge variant="live">Auto Pre-Restore</Badge>}
                    </div>
                    <div className="text-xs text-theme-muted mt-0.5">
                      {s.change_summary} · By {s.created_by_label} · {new Date(s.created_at).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => handleCompareLive(s.snapshot_uid)}>
                      <GitCompare className="h-3.5 w-3.5" /> Compare Live
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleExportSnapshot(s.snapshot_uid)}>
                      <Download className="h-3.5 w-3.5" /> Export
                    </Button>
                    {isOrgAdmin && (
                      <>
                        <Button size="sm" variant="primary" onClick={() => handlePreviewRestore(s.snapshot_uid)}>
                          <RotateCcw className="h-3.5 w-3.5" /> Restore
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            try {
                              await apiFetch(`/snapshots/${s.snapshot_uid}`, { method: "DELETE" });
                              refetchSnapshots();
                            } catch (err: any) {
                              push({ title: "Delete blocked", description: err.message, variant: "error" });
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: BILLING & PLAN UPGRADES (ORG ADMIN) */}
      {isOrgAdmin && tab === "billing" && (
        <div className="space-y-6">
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-amber-500" /> Subscription, Upgrades &amp; Add-Ons
                </h2>
                <p className="text-xs text-theme-muted mt-1">
                  Active Plan: <strong className="text-sky-500">{entitlements?.edition?.name || "Active"}</strong> ·{" "}
                  {entitlements?.days_remaining ?? 0} day(s) remaining
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant={billingCycle === "monthly" ? "primary" : "outline"} onClick={() => setBillingCycle("monthly")}>
                  Monthly Billing
                </Button>
                <Button size="sm" variant={billingCycle === "annual" ? "primary" : "outline"} onClick={() => setBillingCycle("annual")}>
                  Annual Billing
                </Button>
              </div>
            </div>

            {!paymentCfg?.any_gateway_enabled && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-300">
                Online checkout gateways (Razorpay / Stripe) are not configured on this server yet. Contact your Seller Administrator or submit a request via{" "}
                <Link to="/buyers#contact-sales" className="underline font-semibold">/buyers</Link>.
              </div>
            )}

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(publicCatalogue?.editions || []).map((ed: any) => {
                const price = billingCycle === "annual" ? ed.annual_price_inr : ed.monthly_price_inr;
                const isCurrent = entitlements?.edition?.code === ed.code;
                const inCart = cartEditionCode === ed.code;
                return (
                  <div
                    key={ed.code}
                    className={`surface-inset rounded-xl p-4 flex flex-col justify-between space-y-3 text-xs border ${
                      inCart ? "border-amber-500 ring-1 ring-amber-500/40" : "border-transparent"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-theme-primary">{ed.name}</span>
                        {inCart ? (
                          <Badge variant="live">In Cart</Badge>
                        ) : isCurrent ? (
                          <Badge variant="sold">Current</Badge>
                        ) : null}
                      </div>
                      <div className="font-mono text-lg font-bold text-amber-500 mt-1">
                        {price > 0 ? formatINR(price) : ed.price_tag_label || "Custom"}
                      </div>
                      <p className="text-theme-muted mt-1">{ed.customer_description || ed.description}</p>
                    </div>
                    {paymentCfg?.any_gateway_enabled && price > 0 && (
                      <Button
                        size="sm"
                        variant={inCart ? "outline" : isCurrent ? "primary" : "gold"}
                        disabled={checkoutBusy}
                        onClick={() => handleSelectEditionInCart(ed)}
                      >
                        {inCart ? "Remove from Cart" : isCurrent ? "Renew Plan (+Cart)" : "Select Plan (+Cart)"}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>

            {(publicCatalogue?.addons?.length ?? 0) > 0 && (
              <div id="addons" className="border-t border-[var(--border-color)] pt-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-theme-muted">Add-On Modules (Stackable)</div>
                  <span className="text-[11px] text-theme-muted">
                    Redundant add-ons already inside your plan are blocked automatically; partial overlaps are flagged.
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(publicCatalogue?.addons || []).map((ad: any) => {
                    const price = ad.billing_type === "one_time"
                      ? (ad.one_time_price_inr ?? ad.monthly_price_inr)
                      : (billingCycle === "annual" ? ad.annual_price_inr : ad.monthly_price_inr);
                    const inCart = cartAddonCodes.includes(ad.code);
                    const alreadyActive = activeAddonCodes.includes(ad.code);
                    return (
                      <div
                        key={ad.code}
                        className={`surface-inset rounded-lg p-3 text-xs space-y-2 border ${
                          inCart ? "border-indigo-500 ring-1 ring-indigo-500/40" : "border-transparent"
                        }`}
                      >
                        <div className="flex justify-between font-semibold text-theme-primary gap-2">
                          <span>{ad.name}</span>
                          <span className="font-mono text-indigo-400 shrink-0">{formatINR(price)}</span>
                        </div>
                        <p className="text-theme-muted">{ad.description}</p>
                        {paymentCfg?.any_gateway_enabled && price > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <Button
                              size="sm"
                              variant={inCart ? "primary" : "outline"}
                              disabled={checkoutBusy || alreadyActive}
                              onClick={() => handleToggleAddonInCart(ad)}
                            >
                              {alreadyActive ? "Already Active" : inCart ? "Remove Add-On" : (<><Plus className="h-3.5 w-3.5" /> Add to Cart</>)}
                            </Button>
                            {inCart && <Badge variant="live">In Cart</Badge>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          {/* SMART SUBSCRIPTION CART */}
          {paymentCfg?.any_gateway_enabled && (
            <Card glow={!cart.isEmpty} className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-base font-bold uppercase text-theme-primary flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4 text-amber-500" /> Subscription Cart
                </h3>
                {!cart.isEmpty && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setCartEditionCode(null);
                      setCartAddonCodes([]);
                    }}
                  >
                    Clear Cart
                  </Button>
                )}
              </div>

              {cart.isEmpty ? (
                <p className="text-xs text-theme-muted">
                  Your cart is empty. Select a plan above to renew or upgrade, or stack independent add-on modules before checking out.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    {cart.edition && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                        <div>
                          <div className="font-bold text-theme-primary">
                            Base Plan: {cart.edition.name}{" "}
                            <span className="text-[11px] font-normal text-theme-muted">({billingCycle})</span>
                          </div>
                          <div className="text-[11px] text-theme-muted">
                            {entitlements?.edition?.code === cart.edition.code ? "Extends active subscription period" : "Updates organisation edition"}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-amber-500">{formatINR(cart.editionPriceInr)}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${cart.edition.name}`}
                            onClick={() => setCartEditionCode(null)}
                            className="rounded p-1 text-theme-muted hover:text-rose-400"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {cart.addonItems.map((item) => (
                      <div
                        key={item.addon.code}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs ${
                          item.isRedundant || item.missingDependencies.length > 0
                            ? "border-rose-500/40 bg-rose-500/10"
                            : "border-[var(--border-color)] bg-[var(--bg-surface-2)]"
                        }`}
                      >
                        <div>
                          <div className="font-bold text-theme-primary">
                            Add-On: {item.addon.name}{" "}
                            <span className="text-[11px] font-normal text-theme-muted">({item.effectiveCycle})</span>
                          </div>
                          {item.overlappingFeatures.length > 0 && !item.isRedundant && (
                            <div className="text-[11px] text-amber-500 mt-0.5">
                              Partial overlap: {item.overlappingFeatures.join(", ")} already included; adds {item.newFeatures.join(", ")}.
                            </div>
                          )}
                          {item.isRedundant && (
                            <div className="text-[11px] text-rose-400 mt-0.5">
                              100% covered by your selected plan — remove before checkout.
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-indigo-400">{formatINR(item.priceInr)}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${item.addon.name}`}
                            onClick={() => setCartAddonCodes((prev) => prev.filter((c) => c !== item.addon.code))}
                            className="rounded p-1 text-theme-muted hover:text-rose-400"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {cart.warnings.map((w, idx) => (
                    <div key={idx} className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-300">
                      {w}
                    </div>
                  ))}

                  {cart.blockers.map((b, idx) => (
                    <div key={idx} className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
                      {b}
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-color)] pt-3">
                    <div>
                      <div className="text-[11px] uppercase text-theme-muted">Total Cart Amount</div>
                      <div className="font-mono text-xl font-bold text-amber-500">{formatINR(cart.totalInr)}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {paymentCfg.razorpay_enabled && (
                        <Button
                          variant="gold"
                          disabled={!cart.canCheckout || checkoutBusy}
                          onClick={() => handleCartCheckout("razorpay")}
                        >
                          {checkoutBusy ? "Preparing..." : "Proceed to Pay (Razorpay)"}
                        </Button>
                      )}
                      {paymentCfg.stripe_enabled && (
                        <Button
                          variant="primary"
                          disabled={!cart.canCheckout || checkoutBusy}
                          onClick={() => handleCartCheckout("stripe")}
                        >
                          {checkoutBusy ? "Redirecting..." : "Proceed to Pay (Stripe)"}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </Card>
          )}

          <Card className="p-6 space-y-3">
            <h3 className="font-display text-base font-bold uppercase text-theme-primary">Organisation Payment History</h3>
            {billingHistory.length === 0 ? (
              <p className="text-xs text-theme-muted">No online transactions for your organisation yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
                    <tr><th className="p-2">Reference</th><th className="p-2">Item</th><th className="p-2">Provider</th><th className="p-2">Amount</th><th className="p-2">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {billingHistory.map((h: any) => (
                      <tr key={h.transaction_uid}>
                        <td className="p-2 font-mono">{h.transaction_uid}</td>
                        <td className="p-2 font-semibold text-theme-primary">{h.item_name} ({h.billing_cycle})</td>
                        <td className="p-2 uppercase font-mono">{h.provider}</td>
                        <td className="p-2 font-mono">{formatINR(h.amount_inr)}</td>
                        <td className="p-2 uppercase font-semibold">{h.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 4: CUSTOMER FACTORY SETTINGS */}
      {tab === "factory" && isOrgAdmin && (
        <Card className="p-6 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-6 w-6 text-amber-400 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary">
                C. Customer-Level Factory Settings
              </h2>
              <p className="text-xs text-theme-muted">
                Protected by recent administrator password verification. Resets apply only to customer UI/organisation settings and never touch subscriptions, limits, or seller platform controls.
              </p>
            </div>
          </div>

          {!factoryToken ? (
            <form onSubmit={handleUnlockFactory} className="max-w-md space-y-3">
              <Input
                type="password"
                placeholder="Enter your administrator password to unlock"
                value={factoryPassword}
                onChange={(e) => setFactoryPassword(e.target.value)}
                required
              />
              <Button type="submit" variant="primary">
                <Lock className="h-4 w-4" /> Verify Password &amp; Unlock Diagnostics
              </Button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5 mb-2">
                  <CheckCircle2 className="h-4 w-4" /> Diagnostics Unlocked (Recent Auth Active)
                </div>
                <pre className="font-mono text-[11px] text-theme-secondary overflow-x-auto">
                  {JSON.stringify(diagnostics, null, 2)}
                </pre>
              </div>

              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 space-y-3">
                <div className="text-xs font-bold text-rose-300 uppercase">
                  Customer Configuration Reset (Captures Pre-Reset Snapshot Automatically)
                </div>
                <Input
                  placeholder="Type RESET_ORG_CONFIGURATION to confirm"
                  value={resetPhrase}
                  onChange={(e) => setResetPhrase(e.target.value)}
                />
                <Button variant="danger" size="sm" onClick={handleFactoryReset}>
                  Reset Organisation Settings to Defaults
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
