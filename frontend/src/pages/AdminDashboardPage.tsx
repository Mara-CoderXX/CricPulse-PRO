import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  ListOrdered,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, Select, StatusPill } from "@/components/ui/Primitives";
import { PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import type { Player, Team, Tournament } from "@/types";

type AdminTab = "overview" | "teams" | "players" | "settings" | "queue" | "reports" | "system";

export function AdminDashboardPage() {
  const { user } = useAuthStore();
  const { push } = useToastStore();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [selectedTournamentId, setSelectedTournamentId] = useState<number>(1);
  const [playerSearch, setPlayerSearch] = useState("");
  const [basePriceDrafts, setBasePriceDrafts] = useState<Record<number, string>>({});
  const [catDrafts, setCatDrafts] = useState<Record<number, number>>({});

  // Forms state
  const [newTournament, setNewTournament] = useState({
    name: "",
    short_name: "",
    city: "",
    initial_purse: 10000000,
    countdown_seconds: 30,
  });
  const [newCategory, setNewCategory] = useState({ name: "", code: "", base_price: 200000, color: "#00D4FF" });
  const [newUser, setNewUser] = useState({ full_name: "", username: "", email: "", password: "", role_name: "auction_operator" });

  const { data: tournaments = [], refetch: refetchTournaments } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const activeT = tournaments.find((t) => t.id === selectedTournamentId) || tournaments[0];
  const tId = activeT?.id || 1;

  const { data: summary, refetch: refetchSummary } = useQuery({
    queryKey: ["admin-summary", tId],
    queryFn: () => apiFetch<any>(`/tournaments/${tId}/dashboard-summary`),
    enabled: !!tId,
  });

  const { data: teams = [], refetch: refetchTeams } = useQuery({
    queryKey: ["teams", tId],
    queryFn: () => apiFetch<Team[]>(`/teams?tournament_id=${tId}`),
    enabled: !!tId,
  });

  const { data: players = [], refetch: refetchPlayers } = useQuery({
    queryKey: ["players", tId, playerSearch],
    queryFn: () =>
      apiFetch<Player[]>(`/players?tournament_id=${tId}${playerSearch ? `&search=${encodeURIComponent(playerSearch)}` : ""}`),
    enabled: !!tId,
  });

  const { data: reports, refetch: refetchReports } = useQuery({
    queryKey: ["reports", tId],
    queryFn: () => apiFetch<any>(`/reports/${tId}/summary`),
    enabled: !!tId && tab === "reports",
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ["audit-logs", tId],
    queryFn: () => apiFetch<any[]>(`/reports/${tId}/audit-logs`),
    enabled: !!tId && tab === "reports" && user?.role_name !== "registration_manager",
  });

  const { data: backups = [], refetch: refetchBackups } = useQuery({
    queryKey: ["backups"],
    queryFn: () => apiFetch<any[]>("/system/backups"),
    enabled: tab === "system",
  });

  const { data: networkInfo } = useQuery({
    queryKey: ["network-info"],
    queryFn: () => apiFetch<any>("/system/network-info"),
    enabled: tab === "system",
  });

  const [settingsForm, setSettingsForm] = useState({
    initial_purse: activeT?.auction_settings.initial_purse ?? 10000000,
    min_squad_size: activeT?.auction_settings.min_squad_size ?? 11,
    max_squad_size: activeT?.auction_settings.max_squad_size ?? 18,
    base_bid_increment: activeT?.auction_settings.base_bid_increment ?? 50000,
    countdown_seconds: activeT?.auction_settings.countdown_seconds ?? 30,
  });

  const reviewTeam = async (teamId: number, decision: "approved" | "rejected") => {
    try {
      const reason = decision === "rejected" ? window.prompt("Rejection reason:") || "Incomplete documents" : undefined;
      await apiFetch(`/teams/${teamId}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, reason }),
      });
      push({ title: `Team ${decision}`, variant: decision === "approved" ? "success" : "info" });
      refetchTeams();
      refetchSummary();
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const reviewPlayer = async (p: Player, decision: "approved" | "rejected") => {
    try {
      const base_price = Number(basePriceDrafts[p.id] || p.base_price);
      const category_id = catDrafts[p.id] || p.category_id || undefined;
      await apiFetch(`/players/${p.id}/decision`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          base_price,
          category_id,
          reason: decision === "rejected" ? "Did not meet tournament eligibility" : undefined,
        }),
      });
      push({ title: `${p.full_name} ${decision}`, variant: decision === "approved" ? "success" : "info" });
      refetchPlayers();
      refetchSummary();
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiFetch<{ imported: number; skipped: number }>(`/players/import-csv?tournament_id=${tId}`, {
        method: "POST",
        body: fd,
      });
      push({ title: "CSV Imported", description: `${res.imported} imported, ${res.skipped} skipped`, variant: "success" });
      refetchPlayers();
      refetchSummary();
    } catch (err: any) {
      push({ title: "CSV Import Failed", description: err.message, variant: "error" });
    }
  };

  const handleBuildQueue = async () => {
    try {
      const res = await apiFetch<{ added: number }>(`/auction/${tId}/queue/build`, {
        method: "POST",
        body: JSON.stringify({ include_all_approved: true }),
      });
      push({ title: "Auction Queue Updated", description: `${res.added} approved players queued`, variant: "success" });
      refetchPlayers();
    } catch (err: any) {
      push({ title: "Queue Error", description: err.message, variant: "error" });
    }
  };

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<Tournament>("/tournaments", {
        method: "POST",
        body: JSON.stringify(newTournament),
      });
      push({ title: "Tournament Created", description: created.name, variant: "success" });
      setNewTournament({ name: "", short_name: "", city: "", initial_purse: 10000000, countdown_seconds: 30 });
      refetchTournaments();
      setSelectedTournamentId(created.id);
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const handleCreateBackup = async () => {
    try {
      const res = await apiFetch<{ filename: string }>("/system/backups", { method: "POST" });
      push({ title: "Backup Created", description: res.filename, variant: "success" });
      refetchBackups();
    } catch (err: any) {
      push({ title: "Backup Failed", description: err.message, variant: "error" });
    }
  };

  const handleRestoreBackup = async (filename: string) => {
    if (!window.confirm(`Restore database from ${filename}? Current state will be backed up first.`)) return;
    try {
      await apiFetch(`/system/backups/${filename}/restore`, { method: "POST" });
      push({ title: "Database Restored", description: filename, variant: "success" });
      refetchSummary();
      refetchTeams();
      refetchPlayers();
    } catch (err: any) {
      push({ title: "Restore Failed", description: err.message, variant: "error" });
    }
  };

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "teams", label: `Teams (${teams.length})` },
    { id: "players", label: `Players (${players.length})` },
    { id: "settings", label: "Tournament & Rules" },
    { id: "queue", label: "Queue & Users" },
    { id: "reports", label: "Reports & Audit" },
    { id: "system", label: "LAN & Backups" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold uppercase tracking-wider text-white">
            Tournament Admin Headquarters
          </h1>
          <p className="text-xs text-slate-400">
            Manage registrations, auction rules, player pools, reports, and system backups
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Select
            className="w-60"
            value={tId}
            onChange={(e) => setSelectedTournamentId(Number(e.target.value))}
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Button
            variant="outline"
            size="md"
            onClick={() => {
              refetchSummary();
              refetchTeams();
              refetchPlayers();
            }}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
              tab === t.id
                ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                : "text-slate-400 hover:bg-slate-900 hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            {[
              ["Total Teams", summary?.total_teams ?? 0, "text-white"],
              ["Approved Teams", summary?.approved_teams ?? 0, "text-emerald-400"],
              ["Pending Teams", summary?.pending_teams ?? 0, "text-amber-400"],
              ["Approved Players", summary?.approved_players ?? 0, "text-cyan-400"],
              ["Pending Players", summary?.pending_players ?? 0, "text-amber-400"],
              ["Total Spending", formatINR(summary?.total_auction_spending ?? 0, true), "text-purple-400"],
            ].map(([label, val, color]) => (
              <Card key={String(label)} className="p-4">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">{label}</div>
                <div className={`mt-1.5 font-mono text-2xl font-bold ${color}`}>{val}</div>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <Card className="p-4">
              <div className="text-xs text-slate-400">Sold Players</div>
              <div className="mt-1 font-mono text-3xl font-bold text-amber-400">{summary?.sold_players ?? 0}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-400">Unsold Players</div>
              <div className="mt-1 font-mono text-3xl font-bold text-rose-400">{summary?.unsold_players ?? 0}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-400">Remaining in Pool</div>
              <div className="mt-1 font-mono text-3xl font-bold text-cyan-300">{summary?.remaining_players ?? 0}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-400">Auction Status</div>
              <div className="mt-2"><StatusPill status={summary?.auction_status || "idle"} /></div>
            </Card>
          </div>
        </div>
      )}

      {tab === "teams" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((team) => (
            <Card key={team.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <TeamCrest shortName={team.short_name} logoUrl={team.logo_url} primaryColor={team.primary_color} />
                  <div>
                    <div className="font-display text-lg font-bold text-white">{team.name}</div>
                    <div className="font-mono text-xs text-cyan-400">
                      {team.team_code} · {team.city}
                    </div>
                  </div>
                </div>
                <StatusPill status={team.status} />
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <div>
                  <span className="text-slate-400">Owner:</span>{" "}
                  <span className="text-white font-medium">{team.owner_name}</span>
                </div>
                <div>
                  <span className="text-slate-400">Squad:</span>{" "}
                  <span className="font-mono text-white">{team.players_count}</span>
                </div>
                <div>
                  <span className="text-slate-400">Remaining:</span>{" "}
                  <span className="font-mono text-emerald-400">{formatINR(team.remaining_purse, true)}</span>
                </div>
                <div>
                  <span className="text-slate-400">Bidders:</span>{" "}
                  <span className="font-mono text-white">{team.bidders?.length ?? 0}</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                {team.qr_code_path && (
                  <img src={team.qr_code_path} alt="QR" className="h-10 w-10 rounded bg-white p-0.5" />
                )}
                <div className="ml-auto flex gap-2">
                  {team.status !== "approved" && (
                    <Button size="sm" variant="success" onClick={() => reviewTeam(team.id, "approved")}>
                      <Check className="h-3.5 w-3.5" /> Approve
                    </Button>
                  )}
                  {team.status !== "rejected" && (
                    <Button size="sm" variant="danger" onClick={() => reviewTeam(team.id, "rejected")}>
                      <X className="h-3.5 w-3.5" /> Reject
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "players" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              className="max-w-xs"
              placeholder="Search players by name, code, city..."
              value={playerSearch}
              onChange={(e) => setPlayerSearch(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400">
                <FileSpreadsheet className="h-4 w-4 text-cyan-400" />
                Import CSV
                <input type="file" accept=".csv" className="hidden" onChange={handleCsvImport} />
              </label>
              <a href={`/api/players/export-csv?tournament_id=${tId}`} target="_blank" rel="noreferrer">
                <Button variant="outline" size="sm">
                  <Download className="h-4 w-4" /> Export CSV
                </Button>
              </a>
              <Button variant="gold" size="sm" onClick={handleBuildQueue}>
                <ListOrdered className="h-4 w-4" /> Enqueue All Approved
              </Button>
            </div>
          </div>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="p-3">Player</th>
                  <th className="p-3">Role / Class</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Base Price (₹)</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {players.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-900/50">
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        <PlayerAvatar name={p.full_name} photoUrl={p.photo_url} size="sm" />
                        <div>
                          <div className="font-semibold text-white">{p.full_name}</div>
                          <div className="font-mono text-[10px] text-cyan-400">{p.player_code} · {p.city}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="text-slate-200">{p.primary_role}</div>
                      <div className="text-[10px] text-slate-400">{p.classification}</div>
                    </td>
                    <td className="p-3">
                      <Select
                        className="h-8 w-36 text-xs"
                        value={catDrafts[p.id] ?? p.category_id ?? ""}
                        onChange={(e) => setCatDrafts({ ...catDrafts, [p.id]: Number(e.target.value) })}
                      >
                        <option value="">Unassigned</option>
                        {(activeT?.categories || []).map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </Select>
                    </td>
                    <td className="p-3">
                      <Input
                        type="number"
                        className="h-8 w-28 font-mono text-xs"
                        value={basePriceDrafts[p.id] ?? String(p.base_price)}
                        onChange={(e) => setBasePriceDrafts({ ...basePriceDrafts, [p.id]: e.target.value })}
                      />
                    </td>
                    <td className="p-3">
                      <StatusPill status={p.status} />
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <Button size="sm" variant="success" onClick={() => reviewPlayer(p, "approved")}>
                          Approve
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => reviewPlayer(p, "rejected")}>
                          Reject
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "settings" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Settings className="h-5 w-5 text-cyan-400" />
              <h2 className="font-display text-xl font-bold uppercase text-white">Auction Rules &amp; Purse</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Initial Team Purse (₹)</label>
                <Input
                  type="number"
                  value={settingsForm.initial_purse}
                  onChange={(e) => setSettingsForm({ ...settingsForm, initial_purse: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Countdown Seconds</label>
                <Input
                  type="number"
                  value={settingsForm.countdown_seconds}
                  onChange={(e) => setSettingsForm({ ...settingsForm, countdown_seconds: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Min Squad Size</label>
                <Input
                  type="number"
                  value={settingsForm.min_squad_size}
                  onChange={(e) => setSettingsForm({ ...settingsForm, min_squad_size: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Max Squad Size</label>
                <Input
                  type="number"
                  value={settingsForm.max_squad_size}
                  onChange={(e) => setSettingsForm({ ...settingsForm, max_squad_size: Number(e.target.value) })}
                />
              </div>
            </div>
            <Button
              onClick={async () => {
                await apiFetch(`/tournaments/${tId}/settings`, {
                  method: "PATCH",
                  body: JSON.stringify(settingsForm),
                });
                push({ title: "Auction Settings Saved", variant: "success" });
                refetchTournaments();
              }}
            >
              Save Auction Rules
            </Button>

            <div className="border-t border-slate-800 pt-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">Add Player Category</h3>
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Name (e.g. U-19)" value={newCategory.name} onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })} />
                <Input placeholder="Code (e.g. U19)" value={newCategory.code} onChange={(e) => setNewCategory({ ...newCategory, code: e.target.value })} />
                <Input type="number" placeholder="Base Price" value={newCategory.base_price} onChange={(e) => setNewCategory({ ...newCategory, base_price: Number(e.target.value) })} />
                <Button
                  variant="purple"
                  onClick={async () => {
                    try {
                      await apiFetch(`/tournaments/${tId}/categories`, { method: "POST", body: JSON.stringify(newCategory) });
                      push({ title: "Category Added", variant: "success" });
                      setNewCategory({ name: "", code: "", base_price: 200000, color: "#00D4FF" });
                      refetchTournaments();
                    } catch (err: any) {
                      push({ title: "Error", description: err.message, variant: "error" });
                    }
                  }}
                >
                  <Plus className="h-4 w-4" /> Add Category
                </Button>
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="font-display text-xl font-bold uppercase text-white">Create New Tournament</h2>
            <form onSubmit={handleCreateTournament} className="space-y-3">
              <Input placeholder="Tournament Name" value={newTournament.name} onChange={(e) => setNewTournament({ ...newTournament, name: e.target.value })} required />
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Short Name (e.g. CPL)" value={newTournament.short_name} onChange={(e) => setNewTournament({ ...newTournament, short_name: e.target.value })} required />
                <Input placeholder="City / District" value={newTournament.city} onChange={(e) => setNewTournament({ ...newTournament, city: e.target.value })} required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input type="number" placeholder="Initial Purse" value={newTournament.initial_purse} onChange={(e) => setNewTournament({ ...newTournament, initial_purse: Number(e.target.value) })} />
                <Input type="number" placeholder="Timer (sec)" value={newTournament.countdown_seconds} onChange={(e) => setNewTournament({ ...newTournament, countdown_seconds: Number(e.target.value) })} />
              </div>
              <Button type="submit" variant="gold">Create Tournament</Button>
            </form>
          </Card>
        </div>
      )}

      {tab === "queue" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 space-y-4">
            <h2 className="font-display text-xl font-bold uppercase text-white">Auction Queue Management</h2>
            <p className="text-xs text-slate-400">
              Enqueue all approved players into the active auction session or jump straight to the Live Auction Console.
            </p>
            <Button variant="gold" onClick={handleBuildQueue}>
              <ListOrdered className="h-4 w-4" /> Build / Sync Approved Players Queue
            </Button>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-purple-400" />
              <h2 className="font-display text-xl font-bold uppercase text-white">Create Staff / Operator Account</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input placeholder="Full Name" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} />
              <Input placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} />
              <Input type="email" placeholder="Email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} />
              <Input type="password" placeholder="Password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
              <Select value={newUser.role_name} onChange={(e) => setNewUser({ ...newUser, role_name: e.target.value })} className="sm:col-span-2">
                <option value="tournament_admin">Tournament Admin</option>
                <option value="auctioneer">Auctioneer</option>
                <option value="auction_operator">Auction Operator</option>
                <option value="registration_manager">Registration Manager</option>
                <option value="broadcast_operator">Broadcast Operator</option>
              </Select>
            </div>
            <Button
              onClick={async () => {
                try {
                  await apiFetch("/auth/users", { method: "POST", body: JSON.stringify(newUser) });
                  push({ title: "Staff Account Created", description: newUser.username, variant: "success" });
                  setNewUser({ full_name: "", username: "", email: "", password: "", role_name: "auction_operator" });
                } catch (err: any) {
                  push({ title: "Failed", description: err.message, variant: "error" });
                }
              }}
            >
              Create Account
            </Button>
          </Card>
        </div>
      )}

      {tab === "reports" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-white">
                  <TrendingUp className="h-5 w-5 text-cyan-400" /> Team Spending Breakdown
                </h2>
                <Button size="sm" variant="ghost" onClick={() => refetchReports()}>Refresh</Button>
              </div>
              <div className="space-y-3">
                {(reports?.team_spending || []).map((ts: any) => (
                  <div key={ts.team_id} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-white">{ts.name} ({ts.players_count})</span>
                      <span className="font-mono text-amber-300">
                        {formatINR(ts.spent_purse, true)} / {formatINR(ts.initial_purse, true)} ({ts.utilization_pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${ts.utilization_pct}%`, backgroundColor: ts.primary_color }} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="mb-4 font-display text-xl font-bold uppercase text-white">
                Confirmed Auction Transactions
              </h2>
              <div className="max-h-64 overflow-y-auto space-y-2">
                {(reports?.purchase_history || []).length === 0 ? (
                  <p className="text-xs text-slate-400">No finalized player sales yet.</p>
                ) : (
                  reports.purchase_history.map((h: any) => (
                    <div key={h.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
                      <div>
                        <div className="font-semibold text-white">{h.player_name}</div>
                        <div className="text-[10px] text-slate-400">{h.winning_team_name || "UNSOLD"}</div>
                      </div>
                      <div className="text-right">
                        <StatusPill status={h.status} />
                        {h.status === "sold" && (
                          <div className="mt-1 font-mono font-bold text-amber-300">{formatINR(h.final_price)}</div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          <Card className="p-6">
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold uppercase text-white">
              <ShieldAlert className="h-5 w-5 text-purple-400" /> System Audit Log
            </h2>
            <div className="max-h-64 overflow-y-auto space-y-1.5 text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between rounded border border-slate-800/70 bg-slate-950/60 px-3 py-2">
                  <div>
                    <span className="font-mono text-cyan-300">{log.action}</span> ·{" "}
                    <span className="text-slate-300">{log.entity_type} #{log.entity_id}</span>
                  </div>
                  <div className="text-slate-400">
                    {log.user_name} · {new Date(log.created_at).toLocaleTimeString()}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === "system" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 space-y-4">
            <h2 className="font-display text-xl font-bold uppercase text-white">Local Network (LAN) Access</h2>
            <p className="text-xs text-slate-400">
              Share these URLs with teams, auctioneers, projectors, and OBS machines connected to the same Wi-Fi/LAN (zero internet required):
            </p>
            <div className="space-y-2">
              {(networkInfo?.lan_ips || ["127.0.0.1"]).map((ip: string) => (
                <div key={ip} className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3 font-mono text-sm text-cyan-300">
                  http://{ip}:{window.location.port || networkInfo?.backend_port || 8000}
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-white">
                <DatabaseBackup className="h-5 w-5 text-amber-400" /> Database Backups
              </h2>
              <Button variant="gold" size="sm" onClick={handleCreateBackup}>
                Create Backup Now
              </Button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {backups.length === 0 ? (
                <p className="text-xs text-slate-400">No backups created yet.</p>
              ) : (
                backups.map((b) => (
                  <div key={b.filename} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                    <div>
                      <div className="font-mono text-white">{b.filename}</div>
                      <div className="text-[10px] text-slate-400">{(b.size_bytes / 1024).toFixed(1)} KB</div>
                    </div>
                    {user?.role_name === "super_admin" && (
                      <Button size="sm" variant="outline" onClick={() => handleRestoreBackup(b.filename)}>
                        Restore
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
