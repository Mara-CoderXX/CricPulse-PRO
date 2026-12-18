import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, QrCode, UserPlus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, Select, Textarea } from "@/components/ui/Primitives";
import type { Player, Tournament } from "@/types";

export function PlayerRegisterPage() {
  const { push } = useToastStore();
  const [searchParams] = useSearchParams();
  const qrToken = searchParams.get("token");

  const { data: qrInfo, error: qrError } = useQuery({
    queryKey: ["player-qr-info", qrToken],
    queryFn: () => apiFetch<any>(`/players/qr-info/${encodeURIComponent(qrToken || "")}`),
    enabled: !!qrToken,
    retry: false,
  });

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
    enabled: !qrToken,
  });

  const [form, setForm] = useState({
    tournament_id: 1,
    full_name: "",
    date_of_birth: "",
    mobile: "",
    email: "",
    city: "",
    batting_style: "Right-hand bat",
    bowling_style: "Right-arm medium",
    primary_role: "Batsman",
    classification: "District",
    playing_experience: "",
    previous_teams: "",
    achievements: "",
    preferred_category: "BAT",
    password: "",
    matches: 0,
    runs: 0,
    wickets: 0,
    batting_avg: 0,
    strike_rate: 0,
    economy: 0,
    highest_score: "0",
    best_bowling: "0/0",
  });
  const [submitted, setSubmitted] = useState<Player | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const endpoint = qrToken ? `/players/register-qr/${encodeURIComponent(qrToken)}` : "/players/register";
      const bodyPayload = qrToken
        ? {
            full_name: form.full_name,
            date_of_birth: form.date_of_birth || null,
            mobile: form.mobile,
            email: form.email,
            city: form.city,
            batting_style: form.batting_style,
            bowling_style: form.bowling_style,
            primary_role: form.primary_role,
            classification: form.classification,
            playing_experience: form.playing_experience,
            previous_teams: form.previous_teams,
            achievements: form.achievements,
            preferred_category: form.preferred_category,
          }
        : {
            tournament_id: Number(form.tournament_id || tournaments[0]?.id || 1),
            full_name: form.full_name,
            date_of_birth: form.date_of_birth || null,
            mobile: form.mobile,
            email: form.email,
            city: form.city,
            batting_style: form.batting_style,
            bowling_style: form.bowling_style,
            primary_role: form.primary_role,
            classification: form.classification,
            playing_experience: form.playing_experience,
            previous_teams: form.previous_teams,
            achievements: form.achievements,
            preferred_category: form.preferred_category,
            password: form.password,
            stats_json: {
              matches: Number(form.matches),
              runs: Number(form.runs),
              wickets: Number(form.wickets),
              batting_avg: Number(form.batting_avg),
              strike_rate: Number(form.strike_rate),
              economy: Number(form.economy),
              highest_score: form.highest_score,
              best_bowling: form.best_bowling,
            },
          };
      const player = await apiFetch<Player>(endpoint, {
        method: "POST",
        body: JSON.stringify(bodyPayload),
      });
      setSubmitted(player);
      push({ title: "Player Registered (Pending Review)", description: `Code: ${player.player_code}`, variant: "success" });
    } catch (err: any) {
      push({ title: "Registration Error", description: err.message, variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  if (qrToken && qrError) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Card className="p-8 text-center space-y-3 border-rose-500/40">
          <AlertTriangle className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="font-display text-2xl font-bold text-theme-primary">QR Registration Unavailable</h1>
          <p className="text-xs text-theme-muted">{(qrError as Error).message}</p>
        </Card>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card glow className="p-8 text-center space-y-4">
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" />
          <h1 className="font-display text-3xl font-bold text-theme-primary">Player Application Submitted!</h1>
          <p className="text-xs text-theme-muted">Status: Pending Review. Organiser approval is required before entering the auction pool.</p>
          <div className="surface-inset grid grid-cols-2 gap-3 rounded-xl p-4 text-left">
            <div>
              <div className="text-[11px] uppercase text-theme-muted">Registration ID</div>
              <div className="font-mono text-sm font-bold text-sky-500">{submitted.registration_code}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase text-theme-muted">Player Code</div>
              <div className="font-mono text-sm font-bold text-amber-500">{submitted.player_code}</div>
            </div>
          </div>
          {submitted.qr_code_path && (
            <div className="flex flex-col items-center">
              <img src={submitted.qr_code_path} alt="Player QR" className="h-36 w-36 rounded-xl bg-white p-2" />
              <span className="mt-2 text-xs text-slate-400">Official Player Auction Pass QR</span>
            </div>
          )}
          <Button onClick={() => setSubmitted(null)} variant="outline">Register Another Player</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl py-4">
      <Card glow className="p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500">
            <UserPlus className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary">
              Player Auction Registration Portal
            </h1>
            <p className="text-xs text-theme-muted">Submit cricket profile &amp; career statistics for verification</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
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
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Full Name *</label>
            <Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Email *</label>
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Mobile Number *</label>
            <Input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Date of Birth</label>
            <Input type="date" value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">City *</label>
            <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Account Password *</label>
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={6} />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Primary Role *</label>
            <Select value={form.primary_role} onChange={(e) => setForm({ ...form, primary_role: e.target.value })}>
              <option value="Batsman">Batsman</option>
              <option value="Bowler">Bowler</option>
              <option value="All-rounder">All-rounder</option>
              <option value="Wicketkeeper">Wicketkeeper</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Classification</label>
            <Select value={form.classification} onChange={(e) => setForm({ ...form, classification: e.target.value })}>
              <option value="Local">Local Player</option>
              <option value="District">District-level Player</option>
              <option value="State">State-level Player</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Batting Style</label>
            <Select value={form.batting_style} onChange={(e) => setForm({ ...form, batting_style: e.target.value })}>
              <option>Right-hand bat</option>
              <option>Left-hand bat</option>
            </Select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Bowling Style</label>
            <Select value={form.bowling_style} onChange={(e) => setForm({ ...form, bowling_style: e.target.value })}>
              <option>Right-arm fast</option>
              <option>Right-arm medium</option>
              <option>Right-arm offbreak</option>
              <option>Right-arm legbreak</option>
              <option>Left-arm fast</option>
              <option>Slow left-arm orthodox</option>
              <option>None</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Playing Experience</label>
            <Input value={form.playing_experience} onChange={(e) => setForm({ ...form, playing_experience: e.target.value })} placeholder="e.g. 5 Years Club & District" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Previous Teams</label>
            <Input value={form.previous_teams} onChange={(e) => setForm({ ...form, previous_teams: e.target.value })} placeholder="e.g. Deccan XI" />
          </div>

          {/* Career Stats */}
          <div className="sm:col-span-3 pt-2 border-t border-slate-800">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-cyan-400">Career Cricket Statistics</h3>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Matches</label>
            <Input type="number" min={0} value={form.matches} onChange={(e) => setForm({ ...form, matches: Number(e.target.value) })} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Total Runs</label>
            <Input type="number" min={0} value={form.runs} onChange={(e) => setForm({ ...form, runs: Number(e.target.value) })} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Total Wickets</label>
            <Input type="number" min={0} value={form.wickets} onChange={(e) => setForm({ ...form, wickets: Number(e.target.value) })} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Batting Average</label>
            <Input type="number" step="0.1" value={form.batting_avg} onChange={(e) => setForm({ ...form, batting_avg: Number(e.target.value) })} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Strike Rate</label>
            <Input type="number" step="0.1" value={form.strike_rate} onChange={(e) => setForm({ ...form, strike_rate: Number(e.target.value) })} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Bowling Economy</label>
            <Input type="number" step="0.1" value={form.economy} onChange={(e) => setForm({ ...form, economy: Number(e.target.value) })} />
          </div>

          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-300">Key Achievements</label>
            <Textarea rows={2} value={form.achievements} onChange={(e) => setForm({ ...form, achievements: e.target.value })} placeholder="Tournaments won, Man of the Match awards, records..." />
          </div>

          <div className="sm:col-span-3 pt-2">
            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading}>
              {loading ? "Submitting..." : "Complete Player Registration"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
