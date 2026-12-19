import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Copy, Printer, QrCode, Search, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useActiveTournament } from "@/lib/useActiveTournament";
import { formatINR } from "@/lib/utils";
import { useToastStore } from "@/stores/useToastStore";
import { ActionMenu, Badge, Button, Card, ConfirmDialog, Input, Select, StatusPill } from "@/components/ui/Primitives";
import type { Player } from "@/types";

export function PlayerRegistrationDeskPage() {
  const { push } = useToastStore();
  const { tournaments, tournamentId, setTournamentId } = useActiveTournament();
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  const [linkForm, setLinkForm] = useState({
    label: "Open Trials QR",
    expires_in_hours: 168,
    max_submissions: "",
  });

  const [revokeLinkId, setRevokeLinkId] = useState<number | null>(null);

  const { data: stats, refetch: refetchStats } = useQuery({
    queryKey: ["player-reg-stats", tournamentId],
    queryFn: () => apiFetch<any>(`/players/registration-stats?tournament_id=${tournamentId}`),
    enabled: !!tournamentId,
  });

  const { data: links = [], refetch: refetchLinks } = useQuery({
    queryKey: ["player-reg-links", tournamentId],
    queryFn: () => apiFetch<any[]>(`/players/registration-links?tournament_id=${tournamentId}`),
    enabled: !!tournamentId,
  });

  const { data: players = [], refetch: refetchPlayers } = useQuery({
    queryKey: ["desk-players", tournamentId, statusFilter, search],
    queryFn: () =>
      apiFetch<Player[]>(
        `/players?tournament_id=${tournamentId}&status_filter=${encodeURIComponent(statusFilter)}&search=${encodeURIComponent(search)}`
      ),
    enabled: !!tournamentId,
  });

  const createQrLink = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/players/registration-links", {
        method: "POST",
        body: JSON.stringify({
          tournament_id: tournamentId,
          label: linkForm.label,
          expires_in_hours: Number(linkForm.expires_in_hours) || 168,
          max_submissions: linkForm.max_submissions ? Number(linkForm.max_submissions) : null,
        }),
      });
      push({ title: "Player QR Link Generated", variant: "success" });
      refetchLinks();
    } catch (err: any) {
      push({ title: "Failed", description: err.message, variant: "error" });
    }
  };

  const handleDecision = async (playerId: number, decision: string, reason?: string) => {
    try {
      await apiFetch(`/players/${playerId}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, reason }),
      });
      push({ title: `Player marked ${decision.replace("_", " ")}`, variant: "success" });
      refetchPlayers();
      refetchStats();
    } catch (err: any) {
      push({ title: "Action Failed", description: err.message, variant: "error" });
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary flex items-center gap-2">
            <QrCode className="h-6 w-6 text-sky-400" /> Player Registration Desk
          </h1>
          <p className="text-xs text-theme-muted">
            Generate expiring QR self-registration passes, review duplicates, and approve verified players for the auction pool.
          </p>
        </div>
        <Select className="w-60 h-9 text-xs" value={tournamentId ?? ""} onChange={(e) => setTournamentId(Number(e.target.value))}>
          {tournaments.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
      </div>

      {/* Registration Lifecycle Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: "Total Submitted", val: stats?.total ?? 0, color: "text-theme-primary" },
          { label: "Pending", val: stats?.pending ?? 0, color: "text-amber-400" },
          { label: "Under Review", val: stats?.under_review ?? 0, color: "text-sky-400" },
          { label: "Approved", val: stats?.approved ?? 0, color: "text-emerald-400" },
          { label: "Rejected", val: stats?.rejected ?? 0, color: "text-rose-400" },
        ].map((s) => (
          <Card key={s.label} className="p-3">
            <div className="text-[10px] uppercase tracking-wider text-theme-muted">{s.label}</div>
            <div className={`font-mono text-xl font-bold mt-1 ${s.color}`}>{s.val}</div>
          </Card>
        ))}
      </div>

      {/* QR Link Generator + Active Passes */}
      <div className="grid lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-4 p-5 space-y-3">
          <h2 className="font-display text-base font-bold uppercase text-theme-primary">Create Tournament QR Link</h2>
          <form onSubmit={createQrLink} className="space-y-3">
            <Input
              placeholder="Pass Label (e.g. District Trials)"
              value={linkForm.label}
              onChange={(e) => setLinkForm({ ...linkForm, label: e.target.value })}
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                placeholder="Expiry (Hours)"
                value={linkForm.expires_in_hours}
                onChange={(e) => setLinkForm({ ...linkForm, expires_in_hours: Number(e.target.value) })}
              />
              <Input
                type="number"
                placeholder="Max Players (Opt)"
                value={linkForm.max_submissions}
                onChange={(e) => setLinkForm({ ...linkForm, max_submissions: e.target.value })}
              />
            </div>
            <Button type="submit" variant="primary" size="sm" className="w-full">
              <QrCode className="h-4 w-4" /> Generate QR Registration Pass
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-8 p-5 space-y-3">
          <h2 className="font-display text-base font-bold uppercase text-theme-primary">Active QR Self-Registration Links</h2>
          <div className="grid sm:grid-cols-2 gap-3 max-h-64 overflow-y-auto">
            {links.map((l) => {
              const fullUrl = `${window.location.origin}${l.registration_url}`;
              return (
                <div key={l.id} className="surface-inset rounded-xl p-3 flex gap-3 items-center justify-between text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    {l.qr_code_path && (
                      <img src={l.qr_code_path} alt={l.label} className="h-14 w-14 rounded bg-white p-1 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-theme-primary truncate">{l.label}</div>
                      <div className="text-[10px] text-theme-muted">
                        Submissions: {l.submissions_count}{l.max_submissions ? `/${l.max_submissions}` : ""}
                      </div>
                      <StatusPill status={l.is_active ? "active" : "revoked"} />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        navigator.clipboard?.writeText(fullUrl);
                        push({ title: "Registration link copied", variant: "success" });
                      }}
                    >
                      <Copy className="h-3 w-3" />
                    </Button>
                    {l.is_active && (
                      <Button size="sm" variant="danger" onClick={() => setRevokeLinkId(l.id)}>
                        Revoke
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {links.length === 0 && <p className="text-xs text-theme-muted">No QR links generated yet.</p>}
          </div>
        </Card>
      </div>

      {/* Incoming Registrations Review Table */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-400" /> Incoming Player Applications
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Input className="w-48 h-8 text-xs" placeholder="Search name, code, city..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select className="w-40 h-8 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="under_review">Under Review</option>
              <option value="correction_requested">Needs Correction</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </Select>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-color)] uppercase text-theme-muted">
              <tr>
                <th className="p-2.5">Player</th>
                <th className="p-2.5">Role &amp; City</th>
                <th className="p-2.5">Base Price</th>
                <th className="p-2.5">Status &amp; Flags</th>
                <th className="p-2.5 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {players.map((p: any) => (
                <tr key={p.id}>
                  <td className="p-2.5">
                    <div className="font-semibold text-theme-primary">{p.full_name}</div>
                    <div className="font-mono text-[10px] text-theme-muted">{p.player_code} · {p.email}</div>
                  </td>
                  <td className="p-2.5">{p.primary_role} · {p.city}</td>
                  <td className="p-2.5 font-mono">{formatINR(p.base_price)}</td>
                  <td className="p-2.5 space-y-1">
                    <StatusPill status={p.status} />
                    {p.duplicate_of_player_id && (
                      <div className="text-[10px] text-amber-400 flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3" /> Possible Duplicate (#{p.duplicate_of_player_id})
                      </div>
                    )}
                  </td>
                  <td className="p-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      {p.status === "pending" || p.status === "under_review" ? (
                        <Button size="sm" variant="success" onClick={() => handleDecision(p.id, "approved")}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </Button>
                      ) : null}
                      <ActionMenu
                        items={[
                          { label: "Approve for Auction", onClick: () => handleDecision(p.id, "approved") },
                          { label: "Mark Under Review", onClick: () => handleDecision(p.id, "under_review") },
                          { label: "Request Corrections", onClick: () => handleDecision(p.id, "correction_requested", "Please verify contact & role details") },
                          { label: "Reject Application", danger: true, onClick: () => handleDecision(p.id, "rejected", "Rejected by registration desk") },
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

      <ConfirmDialog
        open={revokeLinkId !== null}
        title="Revoke QR Registration Link?"
        description="Players scanning this QR code will immediately be blocked from viewing or submitting registrations."
        confirmLabel="Revoke QR Link"
        onCancel={() => setRevokeLinkId(null)}
        onConfirm={async () => {
          if (revokeLinkId !== null) {
            await apiFetch(`/players/registration-links/${revokeLinkId}/revoke`, { method: "POST" });
            push({ title: "QR Link Revoked", variant: "success" });
            setRevokeLinkId(null);
            refetchLinks();
          }
        }}
      />
    </div>
  );
}
