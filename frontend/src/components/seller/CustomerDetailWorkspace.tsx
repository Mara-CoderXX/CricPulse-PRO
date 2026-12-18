import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Eye, Layers, ShieldCheck, Sliders } from "lucide-react";
import { Badge, Button, Card, Input, Select, StatusPill } from "@/components/ui/Primitives";
import { useToastStore } from "@/stores/useToastStore";
import { formatINR } from "@/lib/utils";

type DetailTab = "overview" | "subscription" | "entitlements" | "usage" | "activity";

const USAGE_METRICS = [
  { key: "max_active_tournaments", usageKey: "active_tournaments", label: "Active Tournaments" },
  { key: "max_total_tournaments", usageKey: "total_tournaments", label: "Total Tournaments" },
  { key: "max_teams_per_tournament", usageKey: "max_teams_in_any_tournament", label: "Teams / Tournament" },
  { key: "max_players_per_tournament", usageKey: "max_players_in_any_tournament", label: "Players / Tournament" },
  { key: "max_users", usageKey: "users", label: "Organisation Users" },
  { key: "max_storage_mb", usageKey: "storage_mb", label: "Storage (MB)" },
  { key: "max_concurrent_matches", usageKey: "concurrent_matches", label: "Concurrent Matches" },
  { key: "max_broadcast_sessions", usageKey: "concurrent_broadcasts", label: "Broadcast Sessions" },
  { key: "api_rate_limit", usageKey: "api_calls_today", label: "API Rate / Calls" },
];

export function CustomerDetailWorkspace({
  customer,
  editions,
  features,
  addons,
  sellerFetch,
  token,
  onReloadCustomer,
  onRefreshList,
  onConfirmAction,
  initialSubTab = "overview",
}: {
  customer: any;
  editions: any[];
  features: any[];
  addons: any[];
  sellerFetch: <T = any>(path: string, tok: string | null, opts?: RequestInit) => Promise<T>;
  token: string | null;
  onReloadCustomer: (orgId: number) => Promise<void>;
  onRefreshList: () => Promise<void>;
  onConfirmAction: (cfg: { title: string; description: string; confirmLabel: string; action: () => Promise<void> }) => void;
  initialSubTab?: DetailTab;
}) {
  const { push } = useToastStore();
  const [subTab, setSubTab] = useState<DetailTab>(initialSubTab);

  const org = customer.organisation;
  const ent = customer.entitlements || {};
  const latestSub = (customer.subscription_history || [])[0];

  // Commercial Agreement Draft (Subscription ONLY)
  const [subForm, setSubForm] = useState({
    edition_code: ent.edition?.code || "starter",
    billing_cycle: ent.billing_cycle || "monthly",
    status: ent.subscription_status === "none" ? "active" : ent.subscription_status || "active",
    duration_days: 30,
    grace_days: 5,
    grandfather_current_limits: true,
    notes: latestSub?.notes || "",
  });
  const [subPreview, setSubPreview] = useState<any>(null);

  // Entitlements Grants Draft
  const [grantAddonCode, setGrantAddonCode] = useState(addons[0]?.code || "addon_broadcast_studio");
  const [grantAddonDays, setGrantAddonDays] = useState("");
  const [customEntForm, setCustomEntForm] = useState({ feature_key: features[0]?.key || "broadcast_studio", enabled: true, reason: "" });

  // Usage Limit Overrides Draft (Usage Limits ONLY)
  const [limitDraft, setLimitDraft] = useState<Record<string, string>>(() => {
    const existing = latestSub?.seller_override_limits || {};
    const init: Record<string, string> = {};
    USAGE_METRICS.forEach((m) => {
      init[m.key] = existing[m.key] !== undefined ? String(existing[m.key]) : "";
    });
    return init;
  });

  const handlePreviewSubscription = async () => {
    try {
      const res = await sellerFetch(`/customers/${org.id}/subscription/preview`, token, {
        method: "POST",
        body: JSON.stringify(subForm),
      });
      setSubPreview(res);
    } catch (err: any) {
      push({ title: "Preview failed", description: err.message, variant: "error" });
    }
  };

  const handleCommitSubscription = async () => {
    try {
      await sellerFetch(`/customers/${org.id}/subscription`, token, {
        method: "PATCH",
        body: JSON.stringify(subForm),
      });
      setSubPreview(null);
      push({ title: "Subscription Agreement Saved", variant: "success" });
      await onReloadCustomer(org.id);
      await onRefreshList();
    } catch (err: any) {
      push({ title: "Update failed", description: err.message, variant: "error" });
    }
  };

  const handleSaveLimits = async () => {
    const overrides: Record<string, number | null> = {};
    Object.entries(limitDraft).forEach(([k, v]) => {
      overrides[k] = v.trim() === "" ? null : Number(v);
    });
    try {
      await sellerFetch(`/customers/${org.id}/limits`, token, {
        method: "PATCH",
        body: JSON.stringify({ overrides }),
      });
      push({ title: "Usage Limits Updated", variant: "success" });
      await onReloadCustomer(org.id);
      await onRefreshList();
    } catch (err: any) {
      push({ title: "Limits update failed", description: err.message, variant: "error" });
    }
  };

  return (
    <Card glow className="p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-4">
        <div>
          <h2 className="font-display text-xl font-bold uppercase text-theme-primary">{org.name}</h2>
          <p className="text-xs text-theme-muted">
            {org.contact_email} · {org.org_type} · Edition: <strong className="text-sky-400">{ent.edition?.name || "None"}</strong>
          </p>
        </div>
        <StatusPill status={org.status === "suspended" ? "rejected" : ent.subscription_status || org.status} />
      </div>

      {/* 5-Tab Customer Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-color)] pb-2">
        {(
          [
            { id: "overview", label: "Overview" },
            { id: "subscription", label: "Subscription" },
            { id: "entitlements", label: "Entitlements" },
            { id: "usage", label: "Usage & Limits" },
            { id: "activity", label: "Activity" },
          ] as const
        ).map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={subTab === t.id ? "gold" : "ghost"}
            onClick={() => setSubTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {/* 1. OVERVIEW */}
      {subTab === "overview" && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="surface-inset rounded-xl p-3">
            <div className="text-theme-muted uppercase text-[10px]">Active Edition</div>
            <div className="font-display text-base font-bold text-theme-primary mt-1">{ent.edition?.name || "Unassigned"}</div>
            <div className="text-theme-muted mt-0.5 capitalize">{ent.billing_cycle || "monthly"} · {ent.days_remaining}d left</div>
          </div>
          <div className="surface-inset rounded-xl p-3">
            <div className="text-theme-muted uppercase text-[10px]">Enabled Modules</div>
            <div className="font-mono text-lg font-bold text-emerald-400 mt-1">{(ent.enabled_features || []).length}</div>
            <div className="text-theme-muted mt-0.5">{(ent.active_addons || []).length} add-on(s) active</div>
          </div>
          <div className="surface-inset rounded-xl p-3">
            <div className="text-theme-muted uppercase text-[10px]">Tournaments / Users</div>
            <div className="font-mono text-lg font-bold text-sky-400 mt-1">
              {ent.usage?.active_tournaments ?? 0} / {ent.users ?? ent.usage?.users ?? 0}
            </div>
            <div className="text-theme-muted mt-0.5">Location: {org.location || "Not set"}</div>
          </div>
          <div className="surface-inset rounded-xl p-3">
            <div className="text-theme-muted uppercase text-[10px]">Onboarding</div>
            <div className="font-bold text-theme-primary mt-1">{org.onboarding_completed ? "Completed" : "In Progress"}</div>
            <div className="text-theme-muted mt-0.5">Default Mode: {org.default_interface_mode}</div>
          </div>
        </div>
      )}

      {/* 2. SUBSCRIPTION AGREEMENT */}
      {subTab === "subscription" && (
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="surface-inset rounded-xl p-4 space-y-3">
            <div className="text-xs font-bold uppercase text-sky-500 flex items-center gap-1.5">
              <Layers className="h-4 w-4" /> Commercial Subscription Agreement
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block text-[10px] uppercase text-theme-muted mb-1">Edition / Package</label>
                <Select value={subForm.edition_code} onChange={(e) => { setSubForm({ ...subForm, edition_code: e.target.value }); setSubPreview(null); }}>
                  {editions.map((ed) => <option key={ed.code} value={ed.code}>{ed.name} ({formatINR(ed.monthly_price_inr)}/mo)</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-[10px] uppercase text-theme-muted mb-1">Billing Cycle</label>
                <Select value={subForm.billing_cycle} onChange={(e) => setSubForm({ ...subForm, billing_cycle: e.target.value })}>
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                  <option value="trial">Trial</option>
                  <option value="custom">Custom Agreement</option>
                </Select>
              </div>
              <div>
                <label className="block text-[10px] uppercase text-theme-muted mb-1">Agreement Status</label>
                <Select value={subForm.status} onChange={(e) => { setSubForm({ ...subForm, status: e.target.value }); setSubPreview(null); }}>
                  <option value="active">Active</option>
                  <option value="trialing">Trialing</option>
                  <option value="grace">Grace Period</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="expired">Expired</option>
                </Select>
              </div>
              <div>
                <label className="block text-[10px] uppercase text-theme-muted mb-1">Duration (Days)</label>
                <Input type="number" value={subForm.duration_days} onChange={(e) => setSubForm({ ...subForm, duration_days: Number(e.target.value) })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-theme-secondary">
              <input
                type="checkbox"
                checked={subForm.grandfather_current_limits}
                onChange={(e) => setSubForm({ ...subForm, grandfather_current_limits: e.target.checked })}
              />
              <span>Preserve grandfathered contract limits if staying on same edition</span>
            </label>
            <Input placeholder="Agreement notes / PO reference..." value={subForm.notes} onChange={(e) => setSubForm({ ...subForm, notes: e.target.value })} />
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={handlePreviewSubscription}>
                <Eye className="h-3.5 w-3.5" /> Preview Impact
              </Button>
              <Button size="sm" variant="gold" onClick={handleCommitSubscription}>
                Confirm Subscription Change
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            {subPreview && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2 text-xs">
                <div className="font-bold text-amber-300 uppercase">
                  Pre-Confirmation Impact: {subPreview.before_edition || "None"} → {subPreview.after_edition}
                </div>
                {subPreview.gained_features.length > 0 && (
                  <div className="text-emerald-300">+ Gained: {subPreview.gained_features.join(", ")}</div>
                )}
                {subPreview.removed_features.length > 0 && (
                  <div className="text-rose-300">- Removed: {subPreview.removed_features.join(", ")}</div>
                )}
                {subPreview.limit_changes.map((lc: any) => (
                  <div key={lc.metric} className="font-mono text-[11px] text-theme-secondary">
                    {lc.metric}: {lc.before} → {lc.after}
                  </div>
                ))}
                <div className="text-[11px] text-theme-muted pt-1">{subPreview.data_preservation_notice}</div>
              </div>
            )}

            <div className="surface-inset rounded-xl p-4 space-y-2 text-xs">
              <div className="text-[11px] font-bold uppercase text-theme-muted">Subscription History</div>
              {(customer.subscription_history || []).map((s: any) => (
                <div key={s.id} className="rounded border border-[var(--border-color)] p-2 flex justify-between">
                  <div>
                    <div className="font-semibold text-theme-primary">{s.edition_name} ({s.billing_cycle})</div>
                    <div className="text-[10px] text-theme-muted">
                      {new Date(s.started_at).toLocaleDateString()} → {new Date(s.expires_at).toLocaleDateString()}
                    </div>
                  </div>
                  <StatusPill status={s.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. DERIVED ENTITLEMENTS */}
      {subTab === "entitlements" && (
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="surface-inset rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold uppercase text-emerald-400 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4" /> Authoritative Effective Entitlements
            </div>
            <p className="text-[11px] text-theme-muted">
              Calculated automatically from active Edition + Add-ons + Custom Approvals + Dependencies.
            </p>
            <div className="max-h-72 overflow-y-auto space-y-1.5 pt-1 text-xs">
              {(ent.enabled_features || []).map((fk: string) => (
                <div key={fk} className="flex items-center justify-between rounded bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <span className="font-mono text-theme-primary">{fk}</span>
                  <Badge variant="sold">{ent.feature_sources?.[fk] || "edition"}</Badge>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="surface-inset rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-bold uppercase text-purple-400">Add-on Modules</div>
              <div className="grid sm:grid-cols-3 gap-2">
                <Select className="sm:col-span-2" value={grantAddonCode} onChange={(e) => setGrantAddonCode(e.target.value)}>
                  {addons.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
                </Select>
                <Input type="number" placeholder="Days (opt)" value={grantAddonDays} onChange={(e) => setGrantAddonDays(e.target.value)} />
              </div>
              <Button
                size="sm"
                variant="purple"
                onClick={async () => {
                  try {
                    await sellerFetch(`/customers/${org.id}/addons`, token, {
                      method: "POST",
                      body: JSON.stringify({
                        addon_code: grantAddonCode,
                        source: grantAddonDays ? "temporary" : "promotional",
                        duration_days: grantAddonDays ? Number(grantAddonDays) : null,
                      }),
                    });
                    push({ title: "Add-on Granted", variant: "success" });
                    await onReloadCustomer(org.id);
                  } catch (err: any) {
                    push({ title: "Dependency Error", description: err.message, variant: "error" });
                  }
                }}
              >
                Grant Add-on
              </Button>
              <div className="space-y-1">
                {(ent.active_addons || []).map((oa: any) => (
                  <div key={oa.id} className="flex items-center justify-between rounded bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs">
                    <span>{oa.name} ({oa.source})</span>
                    <button
                      type="button"
                      className="text-rose-500 hover:underline"
                      onClick={() =>
                        onConfirmAction({
                          title: `Revoke ${oa.name}?`,
                          description: "Removes add-on entitlements immediately for this customer.",
                          confirmLabel: "Revoke",
                          action: async () => {
                            await sellerFetch(`/customers/${org.id}/addons/${oa.id}`, token, { method: "DELETE" });
                            await onReloadCustomer(org.id);
                          },
                        })
                      }
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="surface-inset rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-bold uppercase text-sky-400">Custom Seller-Approved Permission</div>
              <Select value={customEntForm.feature_key} onChange={(e) => setCustomEntForm({ ...customEntForm, feature_key: e.target.value })}>
                {features.map((f) => <option key={f.key} value={f.key}>{f.name} ({f.key})</option>)}
              </Select>
              <Input placeholder="Commercial justification..." value={customEntForm.reason} onChange={(e) => setCustomEntForm({ ...customEntForm, reason: e.target.value })} />
              <Button
                size="sm"
                variant="success"
                onClick={async () => {
                  try {
                    await sellerFetch(`/customers/${org.id}/custom-entitlements`, token, {
                      method: "POST",
                      body: JSON.stringify(customEntForm),
                    });
                    push({ title: "Custom Entitlement Applied", variant: "success" });
                    await onReloadCustomer(org.id);
                  } catch (err: any) {
                    push({ title: "Failed", description: err.message, variant: "error" });
                  }
                }}
              >
                Apply Custom Feature
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 4. USAGE LIMITS & CONSUMPTION */}
      {subTab === "usage" && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {USAGE_METRICS.map((m) => {
              const limit = ent.limits?.[m.key] ?? 0;
              const used = ent.usage?.[m.usageKey] ?? 0;
              const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
              const remaining = limit < 0 ? "Unlimited" : Math.max(0, limit - used);
              const nearLimit = limit > 0 && pct >= 80;

              return (
                <div key={m.key} className="surface-inset rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-theme-primary">{m.label}</span>
                    {nearLimit && <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />}
                  </div>
                  <div className="flex justify-between font-mono text-[11px] text-theme-muted">
                    <span>Used: {used}</span>
                    <span>Limit: {limit < 0 ? "∞" : limit}</span>
                    <span>Rem: {remaining}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full ${pct >= 95 ? "bg-rose-500" : nearLimit ? "bg-amber-400" : "bg-emerald-500"}`}
                      style={{ width: `${limit < 0 ? 10 : pct}%` }}
                    />
                  </div>
                  <Input
                    type="number"
                    className="h-8 text-xs"
                    placeholder="Override limit (blank = plan default)"
                    value={limitDraft[m.key] ?? ""}
                    onChange={(e) => setLimitDraft({ ...limitDraft, [m.key]: e.target.value })}
                  />
                </div>
              );
            })}
          </div>
          <Button size="sm" variant="primary" onClick={handleSaveLimits}>
            <Sliders className="h-3.5 w-3.5" /> Save Usage Limit Overrides
          </Button>
        </div>
      )}

      {/* 5. ACTIVITY */}
      {subTab === "activity" && (
        <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
          {(customer.audit_logs || []).length === 0 ? (
            <p className="text-theme-muted">No recorded activity for this organisation yet.</p>
          ) : (
            customer.audit_logs.map((l: any) => (
              <div key={l.id} className="surface-inset flex justify-between rounded-lg px-3 py-2">
                <span className="font-mono text-sky-400">{l.action}</span>
                <span className="text-theme-muted">{new Date(l.created_at).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}
    </Card>
  );
}
