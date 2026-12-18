import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, KeyRound, Printer, Shield, Ticket } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useToastStore } from "@/stores/useToastStore";
import { ActionMenu, Badge, Button, Card, ConfirmDialog, Input, Select, StatusPill } from "@/components/ui/Primitives";
import type { Team, Tournament } from "@/types";

export function TeamRegistrationDeskPage() {
  const { push } = useToastStore();
  const [tournamentId, setTournamentId] = useState(1);
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [issuedPass, setIssuedPass] = useState<any>(null);
  const [suspendTeamTarget, setSuspendTeamTarget] = useState<Team | null>(null);

  const [form, setForm] = useState({
    name: "",
    short_name: "",
    owner_name: "",
    owner_email: "",
    owner_phone: "",
    city: "",
    representative_name: "",
    representative_phone: "",
  });

  const [passForm, setPassForm] = useState({
    authorised_bidder_name: "",
    authorised_email: "",
    authorised_phone: "",
    expires_in_hours: 72,
  });

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const { data: teams = [], refetch: refetchTeams } = useQuery({
    queryKey: ["desk-teams", tournamentId],
    queryFn: () => apiFetch<Team[]>(`/teams?tournament_id=${tournamentId}`),
  });

  const { data: passes = [], refetch: refetchPasses } = useQuery({
    queryKey: ["team-passes", selectedTeam?.id],
    queryFn: () => apiFetch<any[]>(`/teams/${selectedTeam?.id}/bidder-passes`),
    enabled: !!selectedTeam,
  });

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/teams/register", {
        method: "POST",
        body: JSON.stringify({ ...form, tournament_id: tournamentId }),
      });
      setForm({ name: "", short_name: "", owner_name: "", owner_email: "", owner_phone: "", city: "", representative_name: "", representative_phone: "" });
      push({ title: "Team Registered at Desk", variant: "success" });
      refetchTeams();
    } catch (err: any) {
      push({ title: "Registration Failed", description: err.message, variant: "error" });
    }
  };

  const handleTeamDecision = async (teamId: number, decision: string) => {
    try {
      await apiFetch(`/teams/${teamId}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      push({ title: `Team marked ${decision}`, variant: "success" });
      refetchTeams();
    } catch (err: any) {
      push({ title: "Status Update Failed", description: err.message, variant: "error" });
    }
  };

  const handleIssuePass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeam) return;
    try {
      const res = await apiFetch(`/teams/${selectedTeam.id}/bidder-passes`, {
        method: "POST",
        body: JSON.stringify(passForm),
      });
      setIssuedPass(res);
      setPassForm({ authorised_bidder_name: "", authorised_email: "", authorised_phone: "", expires_in_hours: 72 });
      push({ title: "Bidder Pass Issued", variant: "success" });
      refetchPasses();
    } catch (err: any) {
      push({ title: "Pass Failed", description: err.message, variant: "error" });
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary flex items-center gap-2">
            <Shield className="h-6 w-6 text-amber-400" /> Desk Team Registration &amp; Bidder Passes
          </h1>
          <p className="text-xs text-theme-muted">
            Official desk registration for tournament franchises (no public QR self-registration). Issue &amp; revoke activation-based Bidder Passes.
          </p>
        </div>
        <Select className="w-60 h-9 text-xs" value={tournamentId} onChange={(e) => setTournamentId(Number(e.target.value))}>
          {tournaments.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-5 p-5 space-y-3">
          <h2 className="font-display text-base font-bold uppercase text-theme-primary">Register Team at Desk</h2>
          <form onSubmit={handleCreateTeam} className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <Input className="col-span-2" placeholder="Team Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              <Input placeholder="Code (RS)" value={form.short_name} onChange={(e) => setForm({ ...form, short_name: e.target.value })} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Owner / Captain Name" value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} required />
              <Input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input type="email" placeholder="Owner Email" value={form.owner_email} onChange={(e) => setForm({ ...form, owner_email: e.target.value })} required />
              <Input placeholder="Owner Phone" value={form.owner_phone} onChange={(e) => setForm({ ...form, owner_phone: e.target.value })} required />
            </div>
            <Button type="submit" variant="gold" size="sm" className="w-full">
              Register Franchise at Desk
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-7 p-5 space-y-3 overflow-x-auto">
          <h2 className="font-display text-base font-bold uppercase text-theme-primary">Tournament Franchises ({teams.length})</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
              <tr><th className="p-2">Team</th><th className="p-2">Remaining Purse</th><th className="p-2">Status</th><th className="p-2 text-right">Manage</th></tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {teams.map((t) => (
                <tr key={t.id}>
                  <td className="p-2">
                    <div className="font-bold text-theme-primary">{t.name} ({t.short_name})</div>
                    <div className="text-[10px] text-theme-muted">{t.owner_name} · {t.city}</div>
                  </td>
                  <td className="p-2 font-mono">{formatINR(t.remaining_purse, true)}</td>
                  <td className="p-2"><StatusPill status={t.status} /></td>
                  <td className="p-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button size="sm" variant="outline" onClick={() => { setSelectedTeam(t); setIssuedPass(null); }}>
                        <Ticket className="h-3.5 w-3.5" /> Passes
                      </Button>
                      <ActionMenu
                        items={[
                          { label: "Approve for Auction", onClick: () => handleTeamDecision(t.id, "approved") },
                          { label: "Suspend Team", danger: true, onClick: () => setSuspendTeamTarget(t) },
                          { label: "Reject Team", danger: true, onClick: () => handleTeamDecision(t.id, "rejected") },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      {selectedTeam && (
        <Card glow className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
            <div>
              <h2 className="font-display text-lg font-bold uppercase text-theme-primary">
                Bidder Passes — {selectedTeam.name}
              </h2>
              <p className="text-xs text-theme-muted">Only approved teams can activate passes and bid in live auctions.</p>
            </div>
            <Badge variant={selectedTeam.status === "approved" ? "sold" : "unsold"}>{selectedTeam.status}</Badge>
          </div>

          <div className="grid lg:grid-cols-2 gap-5">
            <form onSubmit={handleIssuePass} className="surface-inset rounded-xl p-4 space-y-3">
              <div className="text-xs font-bold uppercase text-sky-400">Issue / Regenerate Secure Bidder Pass</div>
              <Input placeholder="Authorised Bidder Full Name" value={passForm.authorised_bidder_name} onChange={(e) => setPassForm({ ...passForm, authorised_bidder_name: e.target.value })} required />
              <div className="grid grid-cols-2 gap-2">
                <Input type="email" placeholder="Bidder Email" value={passForm.authorised_email} onChange={(e) => setPassForm({ ...passForm, authorised_email: e.target.value })} required />
                <Input placeholder="Phone (Opt)" value={passForm.authorised_phone} onChange={(e) => setPassForm({ ...passForm, authorised_phone: e.target.value })} />
              </div>
              <Button type="submit" size="sm" variant="primary">
                <KeyRound className="h-3.5 w-3.5" /> Generate Activation Pass
              </Button>
            </form>

            {issuedPass && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-amber-300">Printable Bidder Pass (Zero Passwords)</span>
                  <Button size="sm" variant="outline" onClick={() => window.print()}>
                    <Printer className="h-3 w-3" /> Print Pass
                  </Button>
                </div>
                <div>Team: <strong>{issuedPass.team_name}</strong> · Bidder #{issuedPass.bidder_number}</div>
                <div>Pass Code: <code className="font-mono text-sky-300">{issuedPass.pass_code}</code></div>
                <div>One-Time Activation Token: <code className="font-mono text-emerald-300">{issuedPass.activation_token}</code></div>
                <div className="text-[11px] text-theme-muted">{issuedPass.instructions}</div>
              </div>
            )}
          </div>

          <div className="space-y-2 text-xs">
            {passes.map((p) => (
              <div key={p.id} className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-lg p-3">
                <div>
                  <span className="font-mono font-bold text-sky-400">{p.pass_code}</span> · Bidder #{p.bidder_number} ·{" "}
                  <strong>{p.authorised_bidder_name}</strong> ({p.authorised_email})
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={p.status} />
                  {p.status !== "revoked" && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={async () => {
                        await apiFetch(`/teams/bidder-passes/${p.id}/revoke`, { method: "POST" });
                        push({ title: "Bidder Pass Revoked", variant: "success" });
                        refetchPasses();
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={suspendTeamTarget !== null}
        title={`Suspend ${suspendTeamTarget?.name}?`}
        description="Suspended teams cannot participate or bid in live auctions until reactivated."
        confirmLabel="Suspend Team"
        onCancel={() => setSuspendTeamTarget(null)}
        onConfirm={async () => {
          if (suspendTeamTarget) {
            await handleTeamDecision(suspendTeamTarget.id, "suspended");
            setSuspendTeamTarget(null);
          }
        }}
      />
    </div>
  );
}
