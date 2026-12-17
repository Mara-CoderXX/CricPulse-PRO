import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Shield } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, Select } from "@/components/ui/Primitives";
import type { Team, Tournament } from "@/types";

export function TeamRegisterPage() {
  const { push } = useToastStore();
  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const [form, setForm] = useState({
    tournament_id: 1,
    name: "",
    short_name: "",
    primary_color: "#00D4FF",
    secondary_color: "#7C3AED",
    owner_name: "",
    owner_phone: "",
    owner_email: "",
    city: "",
    representative_name: "",
    representative_phone: "",
    owner_password: "",
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [submittedTeam, setSubmittedTeam] = useState<Team | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const team = await apiFetch<Team>("/teams/register", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          tournament_id: Number(form.tournament_id || tournaments[0]?.id || 1),
        }),
      });
      if (logoFile) {
        const fd = new FormData();
        fd.append("file", logoFile);
        // Logo upload requires auth if logged in; optional here when unauthenticated
        try {
          const uploaded = await apiFetch<{ logo_url: string }>(`/teams/${team.id}/logo`, {
            method: "POST",
            body: fd,
          });
          team.logo_url = uploaded.logo_url;
        } catch {
          // Owner can upload after signing in
        }
      }
      setSubmittedTeam(team);
      push({ title: "Team Registration Submitted", description: `ID: ${team.registration_code}`, variant: "success" });
    } catch (err: any) {
      push({ title: "Registration Failed", description: err.message, variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  if (submittedTeam) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card glow className="p-8 text-center space-y-4">
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" />
          <h1 className="font-display text-3xl font-bold text-white">Team Application Received!</h1>
          <p className="text-sm text-slate-300">
            Your franchise application is pending Tournament Admin verification. Save your unique IDs below.
          </p>
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-left">
            <div>
              <div className="text-[11px] uppercase text-slate-400">Registration ID</div>
              <div className="font-mono text-sm font-bold text-cyan-300">{submittedTeam.registration_code}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase text-slate-400">Team Code</div>
              <div className="font-mono text-sm font-bold text-amber-300">{submittedTeam.team_code}</div>
            </div>
          </div>
          {submittedTeam.qr_code_path && (
            <div className="flex flex-col items-center">
              <img src={submittedTeam.qr_code_path} alt="Team QR" className="h-36 w-36 rounded-xl bg-white p-2" />
              <span className="mt-2 text-xs text-slate-400">Official Franchise Verification QR</span>
            </div>
          )}
          <Button onClick={() => setSubmittedTeam(null)} variant="outline">Register Another Team</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl py-4">
      <Card glow className="p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-500/20 text-purple-400">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-white">
              Franchise Team Registration Portal
            </h1>
            <p className="text-xs text-slate-400">Submit team details to enter the official auction pool</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Tournament</label>
            <Select
              value={form.tournament_id}
              onChange={(e) => setForm({ ...form, tournament_id: Number(e.target.value) })}
            >
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.city})</option>
              ))}
            </Select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Team Name *</label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="e.g. Pune Thunderbolts" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Short Code (2-5 chars) *</label>
            <Input value={form.short_name} onChange={(e) => setForm({ ...form, short_name: e.target.value })} required maxLength={8} placeholder="e.g. PTB" />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Owner Full Name *</label>
            <Input value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Owner Contact Number *</label>
            <Input value={form.owner_phone} onChange={(e) => setForm({ ...form, owner_phone: e.target.value })} required />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Owner Email *</label>
            <Input type="email" value={form.owner_email} onChange={(e) => setForm({ ...form, owner_email: e.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Owner Dashboard Password *</label>
            <Input type="password" value={form.owner_password} onChange={(e) => setForm({ ...form, owner_password: e.target.value })} required minLength={6} placeholder="Create login password" />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">City *</label>
            <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Team Representative Name</label>
            <Input value={form.representative_name} onChange={(e) => setForm({ ...form, representative_name: e.target.value })} />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Primary Brand Color</label>
            <Input type="color" value={form.primary_color} onChange={(e) => setForm({ ...form, primary_color: e.target.value })} className="h-10 p-1" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Team Logo (Optional)</label>
            <Input type="file" accept="image/*" onChange={(e) => setLogoFile(e.target.files?.[0] || null)} className="pt-1.5" />
          </div>

          <div className="sm:col-span-2 pt-2">
            <Button type="submit" variant="gold" size="lg" className="w-full" disabled={loading}>
              {loading ? "Submitting Application..." : "Submit Franchise Registration"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
