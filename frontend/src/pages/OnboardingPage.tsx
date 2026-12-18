import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Rocket, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useToastStore } from "@/stores/useToastStore";
import { Badge, Button, Card, Input } from "@/components/ui/Primitives";
import type { InterfaceMode } from "@/types";

const STEPS = [
  "Welcome",
  "Organisation Profile",
  "Tournament Needs",
  "Interface Mode",
  "Edition & Add-ons",
  "Rules & Setup",
  "Team Invitations",
  "Finish",
];

export function OnboardingPage() {
  const navigate = useNavigate();
  const { fetchMe } = useAuthStore();
  const { fetchEntitlements } = useEntitlementStore();
  const { push } = useToastStore();

  const { data, isLoading } = useQuery({
    queryKey: ["onboarding-state"],
    queryFn: () => apiFetch<any>("/onboarding"),
  });

  const [step, setStep] = useState(1);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    org_name: "",
    org_type: "local_organiser",
    location: "",
    contact_email: "",
    contact_phone: "",
    tournament_name: "",
    tournament_format: "T20",
    expected_teams: 8,
    expected_players: 120,
    auction_required: true,
    scoring_required: true,
    interface_mode: "simple" as InterfaceMode,
    initial_purse: 10000000,
    min_squad_size: 11,
    max_squad_size: 18,
    base_bid_increment: 50000,
    create_tournament: true,
  });

  const [invites, setInvites] = useState<Array<{ full_name: string; email: string; role_name: string }>>([]);
  const [inviteDraft, setInviteDraft] = useState({ full_name: "", email: "", role_name: "scorer" });

  useEffect(() => {
    if (!data) return;
    const prog = data.progress;
    const d = prog?.draft_data || {};
    const o = data.organisation || {};
    setStep(prog?.current_step || 1);
    setCompletedSteps(prog?.completed_steps || []);
    setForm((prev) => ({
      ...prev,
      org_name: d.org_name ?? o.name ?? "",
      org_type: d.org_type ?? o.org_type ?? "local_organiser",
      location: d.location ?? o.location ?? "",
      contact_email: d.contact_email ?? o.contact_email ?? "",
      contact_phone: d.contact_phone ?? o.contact_phone ?? "",
      tournament_name: d.tournament_name ?? "",
      tournament_format: d.tournament_format ?? "T20",
      expected_teams: d.expected_teams ?? 8,
      expected_players: d.expected_players ?? 120,
      auction_required: d.auction_required ?? true,
      scoring_required: d.scoring_required ?? true,
      interface_mode: (d.interface_mode ?? o.default_interface_mode ?? "simple") as InterfaceMode,
      initial_purse: d.initial_purse ?? 10000000,
      min_squad_size: d.min_squad_size ?? 11,
      max_squad_size: d.max_squad_size ?? 18,
      base_bid_increment: d.base_bid_increment ?? 50000,
      create_tournament: d.create_tournament ?? true,
    }));
    if (Array.isArray(d.invites)) setInvites(d.invites);
  }, [data]);

  const autosaveAndMove = async (targetStep: number) => {
    if (step === 2 && !form.org_name.trim()) {
      push({ title: "Organisation Name required", variant: "error" });
      return;
    }
    setSaving(true);
    try {
      const nextCompleted = Array.from(new Set([...completedSteps, step])).sort((a, b) => a - b);
      const res = await apiFetch<any>("/onboarding/step", {
        method: "PUT",
        body: JSON.stringify({
          current_step: targetStep,
          completed_steps: nextCompleted,
          step_data: { ...form, invites },
        }),
      });
      setCompletedSteps(res.completed_steps || nextCompleted);
      setWarnings(res.warnings || []);
      setStep(targetStep);
    } catch (err: any) {
      push({ title: "Autosave failed", description: err.message, variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleComplete = async () => {
    setSaving(true);
    try {
      await apiFetch("/onboarding/complete", {
        method: "POST",
        body: JSON.stringify({
          org_name: form.org_name || undefined,
          org_type: form.org_type,
          location: form.location,
          contact_email: form.contact_email,
          contact_phone: form.contact_phone,
          interface_mode: form.interface_mode,
          create_tournament: form.create_tournament && !!form.tournament_name.trim(),
          tournament_name: form.tournament_name.trim() || undefined,
          tournament_city: form.location || "Local Ground",
          tournament_format: form.tournament_format,
          expected_teams: Number(form.expected_teams),
          expected_players: Number(form.expected_players),
          auction_required: form.auction_required,
          scoring_required: form.scoring_required,
          initial_purse: Number(form.initial_purse),
          min_squad_size: Number(form.min_squad_size),
          max_squad_size: Number(form.max_squad_size),
          base_bid_increment: Number(form.base_bid_increment),
          invites,
        }),
      });
      await fetchMe();
      await fetchEntitlements();
      push({ title: "Setup Complete!", description: "Welcome to your CricPulse Pro workspace.", variant: "success" });
      navigate("/");
    } catch (err: any) {
      push({ title: "Setup failed", description: err.message, variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return <div className="p-8 text-center text-sm text-theme-muted">Loading setup wizard...</div>;
  }

  const ent = data?.entitlements;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      {/* Progress Header */}
      <Card className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Rocket className="h-5 w-5 text-sky-400" />
            <h1 className="font-display text-xl font-bold uppercase tracking-wider text-theme-primary">
              Guided Tournament Setup Wizard
            </h1>
          </div>
          <Badge variant="default">Step {step} of 8</Badge>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
          {STEPS.map((label, idx) => {
            const num = idx + 1;
            const active = step === num;
            const done = completedSteps.includes(num);
            return (
              <button
                key={label}
                type="button"
                onClick={() => autosaveAndMove(num)}
                className={`rounded-lg p-2 text-left text-[10px] border transition-colors ${
                  active
                    ? "border-sky-500 bg-sky-500/15 text-sky-300 font-bold"
                    : done
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-[var(--border-color)] text-theme-muted"
                }`}
              >
                <div className="font-mono">{num}.</div>
                <div className="truncate">{label}</div>
              </button>
            );
          })}
        </div>
      </Card>

      {warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
          {warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Step Content */}
      <Card className="p-6 space-y-5">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-bold text-theme-primary">
              Welcome to CricPulse Pro
            </h2>
            <p className="text-sm text-theme-secondary">
              One platform built for every level of cricket — from a weekend village tournament to national federations.
              Start with Simple Mode in minutes, and enable auctions, live streaming, or sponsorship tools only when you need them.
            </p>
            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] p-4 text-xs text-theme-muted">
              Progress saves automatically at every step. You can leave and resume anytime.
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Organisation Profile</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Organisation / Club Name *</label>
                <Input value={form.org_name} onChange={(e) => setForm({ ...form, org_name: e.target.value })} required />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Organisation Type</label>
                <select
                  className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-theme-primary"
                  value={form.org_type}
                  onChange={(e) => setForm({ ...form, org_type: e.target.value })}
                >
                  <option value="village_club">Village Cricket Club</option>
                  <option value="local_organiser">Local Tournament Organiser</option>
                  <option value="school_college">School / College</option>
                  <option value="academy">Cricket Academy</option>
                  <option value="district_association">District Association</option>
                  <option value="commercial_league">Commercial League</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">City / Location</label>
                <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Contact Email</label>
                <Input value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Contact Phone</label>
                <Input value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} />
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Tournament Requirements</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">First Tournament Name (Optional)</label>
                <Input
                  placeholder="e.g. Gramin Premier Cup 2026"
                  value={form.tournament_name}
                  onChange={(e) => setForm({ ...form, tournament_name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Match Format</label>
                <select
                  className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-theme-primary"
                  value={form.tournament_format}
                  onChange={(e) => setForm({ ...form, tournament_format: e.target.value })}
                >
                  <option value="T10">T10 (Tennis / Fast)</option>
                  <option value="T20">T20</option>
                  <option value="ODI">One Day (40/50 Overs)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Expected Teams</label>
                <Input
                  type="number"
                  value={form.expected_teams}
                  onChange={(e) => setForm({ ...form, expected_teams: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Expected Players</label>
                <Input
                  type="number"
                  value={form.expected_players}
                  onChange={(e) => setForm({ ...form, expected_players: Number(e.target.value) })}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-6 pt-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.auction_required}
                  onChange={(e) => setForm({ ...form, auction_required: e.target.checked })}
                />
                <span>Include Live Player Auction</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.scoring_required}
                  onChange={(e) => setForm({ ...form, scoring_required: e.target.checked })}
                />
                <span>Include Live Ball-by-Ball Scoring</span>
              </label>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Choose Interface Preference</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(
                [
                  {
                    id: "simple",
                    title: "Simple Mode (Recommended)",
                    desc: "Streamlined menus and large guided controls for first-time organisers and clubs.",
                  },
                  {
                    id: "advanced",
                    title: "Advanced Mode",
                    desc: "Full auction configuration, detailed player stats, and match analytics.",
                  },
                  {
                    id: "professional",
                    title: "Professional Mode",
                    desc: "Broadcast studio, sponsor placements, financial ledgers, and full command desk.",
                  },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setForm({ ...form, interface_mode: m.id })}
                  className={`rounded-xl border p-4 text-left transition-all ${
                    form.interface_mode === m.id
                      ? "border-sky-500 bg-sky-500/15"
                      : "border-[var(--border-color)] hover:border-sky-500/40"
                  }`}
                >
                  <div className="font-bold text-sm text-theme-primary">{m.title}</div>
                  <p className="text-xs text-theme-muted mt-1">{m.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary">
              Your Active Edition &amp; Available Modules
            </h2>
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-4">
              <div className="text-sm font-bold text-sky-300">
                Active Edition: {ent?.edition?.name || "Starter"} ({ent?.subscription_status || "active"})
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {(ent?.enabled_features || []).map((fk: string) => (
                  <Badge key={fk} variant="sold">
                    {fk}
                  </Badge>
                ))}
              </div>
            </div>
            {ent?.unavailable_features && Object.keys(ent.unavailable_features).length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase text-theme-muted mb-2">
                  Optional Add-ons (Contact Seller / Platform Admin to Enable)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(data?.recommended_addons || []).map((ad: any) => (
                    <div key={ad.code} className="rounded-lg border border-[var(--border-color)] p-3 text-xs">
                      <div className="font-bold text-theme-primary">
                        {ad.name} · ₹{ad.monthly_price_inr}/mo
                      </div>
                      <div className="text-theme-muted">{ad.description}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary">Essential Tournament Rules</h2>
            {form.interface_mode === "simple" ? (
              <p className="text-xs text-theme-muted">
                Showing essential defaults only (Simple Mode). You can fine-tune bid slabs later in Settings.
              </p>
            ) : null}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Team Purse Budget (INR)</label>
                <Input
                  type="number"
                  value={form.initial_purse}
                  onChange={(e) => setForm({ ...form, initial_purse: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1 text-theme-secondary">Max Squad Size</label>
                <Input
                  type="number"
                  value={form.max_squad_size}
                  onChange={(e) => setForm({ ...form, max_squad_size: Number(e.target.value) })}
                />
              </div>
              {form.interface_mode !== "simple" && (
                <>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-theme-secondary">Min Squad Size</label>
                    <Input
                      type="number"
                      value={form.min_squad_size}
                      onChange={(e) => setForm({ ...form, min_squad_size: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-theme-secondary">Base Bid Increment (INR)</label>
                    <Input
                      type="number"
                      value={form.base_bid_increment}
                      onChange={(e) => setForm({ ...form, base_bid_increment: Number(e.target.value) })}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
              <Users className="h-5 w-5 text-sky-400" /> Team &amp; Staff Invitations (Optional)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Input
                placeholder="Full Name"
                value={inviteDraft.full_name}
                onChange={(e) => setInviteDraft({ ...inviteDraft, full_name: e.target.value })}
              />
              <Input
                placeholder="Email"
                value={inviteDraft.email}
                onChange={(e) => setInviteDraft({ ...inviteDraft, email: e.target.value })}
              />
              <div className="flex gap-2">
                <select
                  className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2 py-2 text-xs text-theme-primary"
                  value={inviteDraft.role_name}
                  onChange={(e) => setInviteDraft({ ...inviteDraft, role_name: e.target.value })}
                >
                  {(data?.invitable_roles || []).map((r: any) => (
                    <option key={r.name} value={r.name}>
                      {r.display_name}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    if (!inviteDraft.full_name.trim() || !inviteDraft.email.trim()) return;
                    setInvites([...invites, inviteDraft]);
                    setInviteDraft({ full_name: "", email: "", role_name: "scorer" });
                  }}
                >
                  Add
                </Button>
              </div>
            </div>
            {invites.length > 0 && (
              <div className="space-y-1.5">
                {invites.map((inv, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded-lg border border-[var(--border-color)] px-3 py-2 text-xs">
                    <span>
                      <strong>{inv.full_name}</strong> ({inv.email}) — {inv.role_name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setInvites(invites.filter((_, i) => i !== idx))}
                      className="text-rose-400 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {step === 8 && (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" /> Configuration Summary
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs rounded-lg border border-[var(--border-color)] p-4 bg-[var(--bg-surface-2)]">
              <div>Organisation: <strong>{form.org_name}</strong></div>
              <div>Interface Mode: <strong className="uppercase">{form.interface_mode}</strong></div>
              <div>First Tournament: <strong>{form.tournament_name || "Skip for now"}</strong></div>
              <div>Staff Invites: <strong>{invites.length} queued</strong></div>
            </div>
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-color)]">
          <Button
            variant="outline"
            disabled={step <= 1 || saving}
            onClick={() => autosaveAndMove(step - 1)}
          >
            <ChevronLeft className="h-4 w-4" /> Previous
          </Button>
          <div className="flex gap-2">
            {step === 7 && (
              <Button variant="ghost" onClick={() => autosaveAndMove(8)}>
                Skip Invitations
              </Button>
            )}
            {step < 8 ? (
              <Button variant="primary" disabled={saving} onClick={() => autosaveAndMove(step + 1)}>
                Save &amp; Continue <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button variant="primary" disabled={saving} onClick={handleComplete}>
                Finish &amp; Open Dashboard
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
