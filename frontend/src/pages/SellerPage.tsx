import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Check, CheckCircle2, Copy, Crown, Key, ShieldCheck, Sparkles, Store } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, StatusPill } from "@/components/ui/Primitives";
import { StadiumLightSweep } from "@/components/MotionScenes";

export function SellerPage() {
  const { user } = useAuthStore();
  const { push } = useToastStore();
  const [selectedPlan, setSelectedPlan] = useState("district_pro");
  const [buyerForm, setBuyerForm] = useState({
    buyer_name: user?.full_name || "",
    buyer_email: user?.email || "",
    organization_name: "",
    device_label: "Primary Auction Server",
  });
  const [issuedLicense, setIssuedLicense] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: plans = [] } = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: () => apiFetch<any[]>("/subscriptions/plans"),
  });

  const { data: subStatus, refetch: refetchStatus } = useQuery({
    queryKey: ["subscription-status"],
    queryFn: () => apiFetch<any>("/subscriptions/status"),
  });

  const { data: sellerConsole, refetch: refetchSeller } = useQuery({
    queryKey: ["seller-licenses"],
    queryFn: () => apiFetch<any>("/seller/licenses"),
    enabled: user?.role_name === "super_admin",
  });

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<any>("/seller/purchase", {
        method: "POST",
        body: JSON.stringify({
          plan_code: selectedPlan,
          ...buyerForm,
        }),
      });
      if (res.remember_token) {
        try {
          window.localStorage?.setItem("cricpulse_sub_remember", res.remember_token);
        } catch {
          // ignore
        }
      }
      setIssuedLicense(res);
      push({
        title: "Subscription Purchased & Remembered!",
        description: `License ${res.license_key} is active for ${res.organization_name}.`,
        variant: "gold",
      });
      refetchStatus();
      if (user?.role_name === "super_admin") refetchSeller();
    } catch (err: any) {
      push({ title: "Purchase Failed", description: err.message, variant: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const toggleLicense = async (id: number) => {
    await apiFetch(`/seller/licenses/${id}/toggle`, { method: "PATCH" });
    refetchSeller();
    refetchStatus();
  };

  return (
    <div className="w-full space-y-8">
      {/* Seller Hero */}
      <Card glow className="relative overflow-hidden p-6 sm:p-10">
        <StadiumLightSweep />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-300">
              <Store className="h-3.5 w-3.5" /> Official CricPulse Pro Store &amp; License Server
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-wide text-theme-primary">
              IPL-Grade Auction Software{" "}
              <span className="bg-gradient-to-r from-sky-500 via-purple-500 to-amber-500 bg-clip-text text-transparent">
                Subscriptions &amp; Licensing
              </span>
            </h1>
            <p className="text-sm sm:text-base text-theme-secondary">
              Choose a tournament license below. Once purchased from the server, your Super Admin subscription is automatically bound and remembered across sessions and offline LAN restarts.
            </p>
          </div>

          {subStatus?.has_active_subscription && subStatus.license && (
            <div className="surface-inset rounded-2xl p-4 sm:min-w-[320px] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-500 flex items-center gap-1">
                  <ShieldCheck className="h-4 w-4" /> Active Server License
                </span>
                <StatusPill status={subStatus.license.status} />
              </div>
              <div className="font-display text-xl font-bold text-theme-primary">
                {subStatus.license.plan_name}
              </div>
              <div className="font-mono text-xs text-sky-500">{subStatus.license.license_key}</div>
              <div className="text-xs text-theme-muted">
                {subStatus.license.days_remaining} days left · Remembered:{" "}
                <strong className="text-theme-primary">
                  {subStatus.remembered_user?.full_name || subStatus.license.buyer_name}
                </strong>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Pricing Tiers */}
      <div className="grid gap-6 md:grid-cols-3">
        {plans.map((plan, idx) => {
          const isSelected = selectedPlan === plan.code;
          return (
            <motion.div
              key={plan.code}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.08 }}
            >
              <Card
                glow={plan.is_popular || isSelected}
                className={`h-full p-6 flex flex-col justify-between transition-all ${
                  isSelected ? "ring-2 ring-sky-500" : ""
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-2xl font-bold uppercase text-theme-primary">{plan.name}</h2>
                    {plan.is_popular && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-950">
                        <Crown className="h-3 w-3" /> Popular
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-theme-muted">{plan.tagline}</p>

                  <div className="my-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-4xl font-bold text-theme-primary">
                      {plan.price_inr === 0 ? "FREE" : formatINR(plan.price_inr)}
                    </span>
                    <span className="text-xs text-theme-muted">/ {plan.duration_days} days</span>
                  </div>

                  <ul className="space-y-2 text-xs text-theme-secondary">
                    {(plan.features || []).map((f: string) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className="h-4 w-4 shrink-0 text-emerald-500" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  className="mt-6 w-full"
                  variant={isSelected ? "gold" : plan.is_popular ? "primary" : "outline"}
                  onClick={() => setSelectedPlan(plan.code)}
                >
                  {isSelected ? "Selected Plan" : `Choose ${plan.name}`}
                </Button>
              </Card>
            </motion.div>
          );
        })}
      </div>

      {/* Purchase & Instant Key Generation */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-500" />
            <h2 className="font-display text-2xl font-bold uppercase text-theme-primary">
              Purchase &amp; Activate Subscription
            </h2>
          </div>
          <p className="text-xs text-theme-muted">
            Selected Plan: <strong className="text-sky-500 uppercase">{selectedPlan.replace("_", " ")}</strong>
          </p>

          <form onSubmit={handlePurchase} className="space-y-3">
            <Input
              placeholder="League / Organization Name *"
              value={buyerForm.organization_name}
              onChange={(e) => setBuyerForm({ ...buyerForm, organization_name: e.target.value })}
              required
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                placeholder="Super Admin Full Name *"
                value={buyerForm.buyer_name}
                onChange={(e) => setBuyerForm({ ...buyerForm, buyer_name: e.target.value })}
                required
              />
              <Input
                type="email"
                placeholder="Super Admin Email *"
                value={buyerForm.buyer_email}
                onChange={(e) => setBuyerForm({ ...buyerForm, buyer_email: e.target.value })}
                required
              />
            </div>
            <Input
              placeholder="Server / Device Label"
              value={buyerForm.device_label}
              onChange={(e) => setBuyerForm({ ...buyerForm, device_label: e.target.value })}
            />
            <Button type="submit" variant="gold" size="lg" className="w-full" disabled={submitting}>
              {submitting ? "Processing Server License..." : "Complete Purchase & Remember User"}
            </Button>
          </form>
        </Card>

        {issuedLicense ? (
          <Card glow className="p-6 space-y-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              <div>
                <h3 className="font-display text-2xl font-bold text-theme-primary">License Key Issued!</h3>
                <p className="text-xs text-theme-muted">Saved &amp; remembered on this server automatically</p>
              </div>
            </div>
            <div className="surface-inset rounded-xl p-4 space-y-2">
              <div className="text-[11px] uppercase text-theme-muted">Official License Key</div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xl font-bold text-sky-500">{issuedLicense.license_key}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(issuedLicense.license_key);
                    push({ title: "License Key Copied", variant: "success" });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="text-xs text-theme-secondary">
                Plan: <strong>{issuedLicense.plan_name}</strong> · Valid for{" "}
                <strong>{issuedLicense.days_remaining} days</strong> · Ref: {issuedLicense.payment_reference}
              </div>
            </div>
          </Card>
        ) : (
          <Card className="p-6 flex flex-col justify-center space-y-3">
            <Key className="h-10 w-10 text-sky-500" />
            <h3 className="font-display text-xl font-bold uppercase text-theme-primary">
              How Server Subscription Remembering Works
            </h3>
            <ul className="space-y-2 text-xs text-theme-secondary list-disc list-inside">
              <li>When the Super Admin purchases a plan here, the server issues a cryptographic license key and a persistent remember token.</li>
              <li>Both the database license record and browser remember token persist across browser refreshes, server restarts, and offline LAN tournament days.</li>
              <li>Operators, Teams, Players, and Viewers inherit access under the active Super Admin tournament license without needing separate subscriptions.</li>
            </ul>
          </Card>
        )}
      </div>

      {/* Vendor / Seller License Management Ledger (Super Admin view) */}
      {user?.role_name === "super_admin" && sellerConsole && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold uppercase text-theme-primary">
                Seller Revenue &amp; Issued Licenses
              </h2>
              <p className="text-xs text-theme-muted">
                Manage all customer subscriptions sold from this server
              </p>
            </div>
            <div className="flex gap-4 font-mono text-sm">
              <div className="surface-inset rounded-lg px-3 py-2">
                Revenue: <strong className="text-emerald-500">{formatINR(sellerConsole.total_revenue_inr)}</strong>
              </div>
              <div className="surface-inset rounded-lg px-3 py-2">
                Active: <strong className="text-sky-500">{sellerConsole.active_licenses} / {sellerConsole.total_licenses}</strong>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-color)] text-[11px] uppercase text-theme-muted">
                <tr>
                  <th className="p-2.5">License Key</th>
                  <th className="p-2.5">Organization / Buyer</th>
                  <th className="p-2.5">Plan</th>
                  <th className="p-2.5">Paid</th>
                  <th className="p-2.5">Days Left</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {sellerConsole.licenses.map((lic: any) => (
                  <tr key={lic.id}>
                    <td className="p-2.5 font-mono font-bold text-sky-500">{lic.license_key}</td>
                    <td className="p-2.5">
                      <div className="font-semibold text-theme-primary">{lic.organization_name}</div>
                      <div className="text-[10px] text-theme-muted">{lic.buyer_name} ({lic.buyer_email})</div>
                    </td>
                    <td className="p-2.5 text-theme-secondary">{lic.plan_name}</td>
                    <td className="p-2.5 font-mono text-theme-primary">{formatINR(lic.amount_paid_inr)}</td>
                    <td className="p-2.5 font-mono text-theme-secondary">{lic.days_remaining}d</td>
                    <td className="p-2.5"><StatusPill status={lic.status} /></td>
                    <td className="p-2.5 text-right">
                      <Button size="sm" variant="outline" onClick={() => toggleLicense(lic.id)}>
                        {lic.status === "active" ? "Revoke" : "Reactivate"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
