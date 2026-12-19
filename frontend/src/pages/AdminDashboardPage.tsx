import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Check,
  CreditCard,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  Key,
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
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, Select, StatusPill } from "@/components/ui/Primitives";
import { PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import { SuperAdminUserGuide } from "@/components/SuperAdminUserGuide";
import type { Player, Team, Tournament } from "@/types";

type AdminTab = "overview" | "teams" | "players" | "settings" | "queue" | "reports" | "system" | "billing" | "guide";

export function AdminDashboardPage() {
  const { user, hasRole } = useAuthStore();
  const isOrgAdmin = hasRole("super_admin", "org_admin");
  const { hasFeature, entitlements } = useEntitlementStore();
  const { push } = useToastStore();
  const biddingEntitled = hasFeature("auction_engine");
  const [searchParams, setSearchParams] = useSearchParams();
  const allowedTabs: AdminTab[] = ["overview", "teams", "players", "settings", "queue", "reports", "system", "billing", "guide"];
  const [tab, setTab] = useState<AdminTab>(() => {
    const req = searchParams.get("tab") as AdminTab | null;
    if (req && allowedTabs.includes(req)) {
      if ((req === "billing" || req === "guide") && !isOrgAdmin) return "overview";
      return req;
    }
    return "overview";
  });

  const selectTab = (nextTab: AdminTab) => {
    setTab(nextTab);
    setSearchParams({ tab: nextTab }, { replace: true });
  };

  useEffect(() => {
    const req = searchParams.get("tab") as AdminTab | null;
    if (req && allowedTabs.includes(req) && req !== tab) {
      if ((req === "billing" || req === "guide") && !isOrgAdmin) return;
      setTab(req);
    }
  }, [searchParams, isOrgAdmin]);
  const [selectedTournamentId, setSelectedTournamentId] = useState<number>(1);
  const [playerSearch, setPlayerSearch] = useState("");
  const [basePriceDrafts, setBasePriceDrafts] = useState<Record<number, string>>({});
  const [catDrafts, setCatDrafts] = useState<Record<number, number>>({});
  const [licenseInput, setLicenseInput] = useState("");

  const [newTournament, setNewTournament] = useState({
    name: "",
    short_name: "",
    city: "",
    initial_purse: 10000000,
    countdown_seconds: 30,
  });
  const [newCategory, setNewCategory] = useState({ name: "", code: "", base_price: 200000, color: "#00D4FF" });
  const [newUser, setNewUser] = useState({ full_name: "", username: "", email: "", password: "", role_name: "operator" });

  const { data: tournaments = [], refetch: refetchTournaments } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const activeT = tournaments.find((t) => t.id === selectedTournamentId) || tournaments[0];
  const tId = activeT?.id ?? null;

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
    enabled: !!tId && tab === "reports",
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

  const { data: integrations, refetch: refetchIntegrations } = useQuery({
    queryKey: ["system-integrations"],
    queryFn: () => apiFetch<any>("/system/integrations"),
    enabled: tab === "system",
  });

  const [testEmailAddr, setTestEmailAddr] = useState("");
  const [integForm, setIntegForm] = useState({
    resend_api_key: "",
    email_from: "",
  });

  const { data: subStatus, refetch: refetchSub } = useQuery({
    queryKey: ["subscription-status"],
    queryFn: () => apiFetch<any>("/subscriptions/status"),
  });

  const [settingsForm, setSettingsForm] = useState({
    initial_purse: 10000000,
    min_squad_size: 11,
    max_squad_size: 18,
    base_bid_increment: 50000,
    countdown_seconds: 30,
  });

  useEffect(() => {
    if (activeT?.auction_settings) {
      setSettingsForm({
        initial_purse: activeT.auction_settings.initial_purse ?? 10000000,
        min_squad_size: activeT.auction_settings.min_squad_size ?? 11,
        max_squad_size: activeT.auction_settings.max_squad_size ?? 18,
        base_bid_increment: activeT.auction_settings.base_bid_increment ?? 50000,
        countdown_seconds: activeT.auction_settings.countdown_seconds ?? 30,
      });
    }
  }, [activeT?.id]);

  const handleExportCsv = async () => {
    try {
      const csvText = await apiFetch<string>(`/players/export-csv?tournament_id=${tId}`);
      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `players_tournament_${tId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      push({ title: "CSV Export Failed", description: err.message, variant: "error" });
    }
  };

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
      push({ title: "Tournament Creation Blocked", description: err.message, variant: "error" });
    }
  };

  const handleActivateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>("/subscriptions/activate", {
        method: "POST",
        body: JSON.stringify({ license_key: licenseInput }),
      });
      if (res.remember_token) {
        try {
          window.localStorage?.setItem("cricpulse_sub_remember", res.remember_token);
        } catch {
          // ignore
        }
      }
      setLicenseInput("");
      push({ title: "Subscription Activated!", description: `${res.plan_name} remembered on this server.`, variant: "gold" });
      refetchSub();
    } catch (err: any) {
      push({ title: "Activation Failed", description: err.message, variant: "error" });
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

  const tabs: Array<{ id: AdminTab; label: string; superOnly?: boolean }> = [
    { id: "overview", label: "Overview" },
    { id: "teams", label: `Teams (${teams.length})` },
    { id: "players", label: `Players (${players.length})` },
    { id: "settings", label: "Tournament & Rules" },
    { id: "queue", label: biddingEntitled ? "Queue & Users" : "Staff & Users" },
    { id: "reports", label: "Reports & Audit" },
    { id: "system", label: "LAN & Backups" },
    { id: "billing", label: "Subscription", superOnly: true },
    { id: "guide", label: "User Guide", superOnly: true },
  ];

  const visibleTabs = tabs.filter((t) => !t.superOnly || isOrgAdmin);

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold uppercase tracking-wider text-theme-primary">
            {isOrgAdmin ? "Organisation Command Center" : "Operations Headquarters"}
          </h1>
          <p className="text-xs text-theme-muted">
            Manage registrations, auction rules, player pools, reports, subscriptions, and backups
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {subStatus && (() => {
            const ent = subStatus.entitlements;
            const activeSub = ent ? Boolean(ent.is_active) : Boolean(subStatus.has_active_subscription);
            const planLabel = ent?.edition?.name || subStatus.license?.plan_name || "Active Plan";
            const daysLeft = ent?.days_remaining ?? subStatus.license?.days_remaining ?? 0;
            return (
              <button
                type="button"
                onClick={() => (isOrgAdmin ? selectTab("billing") : selectTab("overview"))}
                title={isOrgAdmin ? "Open Subscription & Add-Ons" : undefined}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeSub
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/25"
                    : "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300 hover:bg-rose-500/25"
                }`}
              >
                {activeSub ? `Plan: ${planLabel} (${daysLeft}d)` : "No Active Subscription"}
              </button>
            );
          })()}
          <Select className="w-full sm:w-60" value={tId} onChange={(e) => setSelectedTournamentId(Number(e.target.value))}>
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
      <div className="flex flex-wrap gap-2 border-b border-[var(--border-color)] pb-3">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            onClick={() => selectTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
              tab === t.id
                ? "bg-sky-500/15 text-sky-600 dark:text-cyan-300 border border-sky-500/40"
                : "text-theme-secondary hover:bg-sky-500/10 hover:text-theme-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {[
              ["Total Teams", summary?.total_teams ?? 0, "text-theme-primary"],
              ["Approved Teams", summary?.approved_teams ?? 0, "text-emerald-500"],
              ["Pending Teams", summary?.pending_teams ?? 0, "text-amber-500"],
              ["Approved Players", summary?.approved_players ?? 0, "text-sky-500"],
              ["Pending Players", summary?.pending_players ?? 0, "text-amber-500"],
              ["Total Spending", formatINR(summary?.total_auction_spending ?? 0, true), "text-purple-500"],
            ].map(([label, val, color]) => (
              <Card key={String(label)} className="p-4">
                <div className="text-[11px] uppercase tracking-wider text-theme-muted">{label}</div>
                <div className={`mt-1.5 font-mono text-2xl font-bold ${color}`}>{val}</div>
              </Card>
            ))}
          </div>

          {biddingEntitled && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="p-4">
                <div className="text-xs text-theme-muted">Sold Players</div>
                <div className="mt-1 font-mono text-3xl font-bold text-amber-500">{summary?.sold_players ?? 0}</div>
              </Card>
              <Card className="p-4">
                <div className="text-xs text-theme-muted">Unsold Players</div>
                <div className="mt-1 font-mono text-3xl font-bold text-rose-500">{summary?.unsold_players ?? 0}</div>
              </Card>
              <Card className="p-4">
                <div className="text-xs text-theme-muted">Remaining in Pool</div>
                <div className="mt-1 font-mono text-3xl font-bold text-sky-500">{summary?.remaining_players ?? 0}</div>
              </Card>
              <Card className="p-4">
                <div className="text-xs text-theme-muted">Auction Status</div>
                <div className="mt-2"><StatusPill status={summary?.auction_status || "idle"} /></div>
              </Card>
            </div>
          )}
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
                    <div className="font-display text-lg font-bold text-theme-primary">{team.name}</div>
                    <div className="font-mono text-xs text-sky-500">
                      {team.team_code} · {team.city}
                    </div>
                  </div>
                </div>
                <StatusPill status={team.status} />
              </div>

              <div className="surface-inset grid grid-cols-2 gap-2 rounded-lg p-3 text-xs">
                <div>
                  <span className="text-theme-muted">Owner:</span>{" "}
                  <span className="text-theme-primary font-medium">{team.owner_name}</span>
                </div>
                <div>
                  <span className="text-theme-muted">Squad:</span>{" "}
                  <span className="font-mono text-theme-primary">{team.players_count}</span>
                </div>
                <div>
                  <span className="text-theme-muted">Remaining:</span>{" "}
                  <span className="font-mono text-emerald-500">{formatINR(team.remaining_purse, true)}</span>
                </div>
                <div>
                  <span className="text-theme-muted">Bidders:</span>{" "}
                  <span className="font-mono text-theme-primary">{team.bidders?.length ?? 0}</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                {team.qr_code_path && (
                  <img src={team.qr_code_path} alt="QR" className="h-10 w-10 rounded bg-white p-0.5 border border-slate-200" />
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
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs font-semibold text-theme-primary hover:border-sky-500">
                <FileSpreadsheet className="h-4 w-4 text-sky-500" />
                Import CSV
                <input type="file" accept=".csv" className="hidden" onChange={handleCsvImport} />
              </label>
              <Button variant="outline" size="sm" onClick={handleExportCsv}>
                <Download className="h-4 w-4" /> Export CSV
              </Button>
              <Button variant="gold" size="sm" onClick={handleBuildQueue}>
                <ListOrdered className="h-4 w-4" /> Enqueue All Approved
              </Button>
            </div>
          </div>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-color)] text-[11px] uppercase tracking-wider text-theme-muted">
                <tr>
                  <th className="p-3">Player</th>
                  <th className="p-3">Role / Class</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Base Price (₹)</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {players.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        <PlayerAvatar name={p.full_name} photoUrl={p.photo_url} size="sm" />
                        <div>
                          <div className="font-semibold text-theme-primary">{p.full_name}</div>
                          <div className="font-mono text-[10px] text-sky-500">{p.player_code} · {p.city}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="text-theme-primary">{p.primary_role}</div>
                      <div className="text-[10px] text-theme-muted">{p.classification}</div>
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
              <Settings className="h-5 w-5 text-sky-500" />
              <h2 className="font-display text-xl font-bold uppercase text-theme-primary">Auction Rules &amp; Purse</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-theme-muted">Initial Team Purse (₹)</label>
                <Input
                  type="number"
                  value={settingsForm.initial_purse}
                  onChange={(e) => setSettingsForm({ ...settingsForm, initial_purse: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-theme-muted">Countdown Seconds</label>
                <Input
                  type="number"
                  value={settingsForm.countdown_seconds}
                  onChange={(e) => setSettingsForm({ ...settingsForm, countdown_seconds: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-theme-muted">Min Squad Size</label>
                <Input
                  type="number"
                  value={settingsForm.min_squad_size}
                  onChange={(e) => setSettingsForm({ ...settingsForm, min_squad_size: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-theme-muted">Max Squad Size</label>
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

            <div className="border-t border-[var(--border-color)] pt-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-theme-secondary">Add Player Category</h3>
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
            <h2 className="font-display text-xl font-bold uppercase text-theme-primary">Create New Tournament</h2>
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
            <h2 className="font-display text-xl font-bold uppercase text-theme-primary">Auction Queue Management</h2>
            <p className="text-xs text-theme-muted">
              Enqueue all approved players into the active auction session or open the Live Auction Console.
            </p>
            <Button variant="gold" onClick={handleBuildQueue}>
              <ListOrdered className="h-4 w-4" /> Build / Sync Approved Players Queue
            </Button>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-purple-500" />
              <h2 className="font-display text-xl font-bold uppercase text-theme-primary">Create User Account (5 Roles)</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input placeholder="Full Name" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} />
              <Input placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} />
              <Input type="email" placeholder="Email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} />
              <Input type="password" placeholder="Password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
              <Select value={newUser.role_name} onChange={(e) => setNewUser({ ...newUser, role_name: e.target.value })} className="sm:col-span-2">
                <option value="operator">Operator (Auction, Queue, Approvals &amp; OBS)</option>
                <option value="team">Team (Franchise Owner &amp; Bidder)</option>
                <option value="player">Player</option>
                <option value="viewer">Viewer</option>
                {user?.role_name === "super_admin" && <option value="super_admin">Super Admin</option>}
              </Select>
            </div>
            <Button
              onClick={async () => {
                try {
                  await apiFetch("/auth/users", { method: "POST", body: JSON.stringify(newUser) });
                  push({ title: "Account Created", description: newUser.username, variant: "success" });
                  setNewUser({ full_name: "", username: "", email: "", password: "", role_name: "operator" });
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
                <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
                  <TrendingUp className="h-5 w-5 text-sky-500" /> Team Spending Breakdown
                </h2>
                <Button size="sm" variant="ghost" onClick={() => refetchReports()}>Refresh</Button>
              </div>
              <div className="space-y-3">
                {(reports?.team_spending || []).map((ts: any) => (
                  <div key={ts.team_id} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-theme-primary">{ts.name} ({ts.players_count})</span>
                      <span className="font-mono text-amber-500">
                        {formatINR(ts.spent_purse, true)} / {formatINR(ts.initial_purse, true)} ({ts.utilization_pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-500/20 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${ts.utilization_pct}%`, backgroundColor: ts.primary_color }} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="mb-4 font-display text-xl font-bold uppercase text-theme-primary">
                Confirmed Auction Transactions
              </h2>
              <div className="max-h-64 overflow-y-auto space-y-2">
                {(reports?.purchase_history || []).length === 0 ? (
                  <p className="text-xs text-theme-muted">No finalized player sales yet.</p>
                ) : (
                  reports.purchase_history.map((h: any) => (
                    <div key={h.id} className="surface-inset flex items-center justify-between rounded-lg px-3 py-2 text-xs">
                      <div>
                        <div className="font-semibold text-theme-primary">{h.player_name}</div>
                        <div className="text-[10px] text-theme-muted">{h.winning_team_name || "UNSOLD"}</div>
                      </div>
                      <div className="text-right">
                        <StatusPill status={h.status} />
                        {h.status === "sold" && (
                          <div className="mt-1 font-mono font-bold text-amber-500">{formatINR(h.final_price)}</div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          <Card className="p-6">
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
              <ShieldAlert className="h-5 w-5 text-purple-500" /> System Audit Log
            </h2>
            <div className="max-h-64 overflow-y-auto space-y-1.5 text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="surface-inset flex items-center justify-between rounded px-3 py-2">
                  <div>
                    <span className="font-mono text-sky-500">{log.action}</span> ·{" "}
                    <span className="text-theme-primary">{log.entity_type} #{log.entity_id}</span>
                  </div>
                  <div className="text-theme-muted">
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
            <h2 className="font-display text-xl font-bold uppercase text-theme-primary">Local Network (LAN) Access</h2>
            <p className="text-xs text-theme-muted">
              Share these URLs with teams, operators, projectors, and OBS machines on the same Wi-Fi/LAN:
            </p>
            <div className="space-y-2">
              {(networkInfo?.lan_ips || ["127.0.0.1"]).map((ip: string) => (
                <div key={ip} className="rounded-lg border border-sky-500/35 bg-sky-500/10 p-3 font-mono text-sm text-sky-600 dark:text-cyan-300">
                  http://{ip}:{window.location.port || networkInfo?.backend_port || 8000}
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
                <DatabaseBackup className="h-5 w-5 text-amber-500" /> Database Backups
              </h2>
              <Button variant="gold" size="sm" onClick={handleCreateBackup}>
                Create Backup Now
              </Button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {backups.length === 0 ? (
                <p className="text-xs text-theme-muted">No backups created yet.</p>
              ) : (
                backups.map((b) => (
                  <div key={b.filename} className="surface-inset flex items-center justify-between rounded-lg p-3 text-xs">
                    <div>
                      <div className="font-mono text-theme-primary">{b.filename}</div>
                      <div className="text-[10px] text-theme-muted">{(b.size_bytes / 1024).toFixed(1)} KB</div>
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

          <Card className="lg:col-span-2 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold uppercase text-theme-primary">
                League Email Notifications (Resend)
              </h2>
              <div className="flex gap-2 text-xs">
                <span className={`rounded-full px-3 py-1 font-semibold ${integrations?.resend_configured ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"}`}>
                  Resend: {integrations?.resend_configured ? "Connected" : "Local Log Mode"}
                </span>
              </div>
            </div>

            {user?.role_name === "super_admin" && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    type="password"
                    placeholder="Resend API Key (re_...)"
                    value={integForm.resend_api_key}
                    onChange={(e) => setIntegForm({ ...integForm, resend_api_key: e.target.value })}
                  />
                  <Input
                    placeholder={`From Email (${integrations?.email_from || "CricPulse <onboarding@resend.dev>"})`}
                    value={integForm.email_from}
                    onChange={(e) => setIntegForm({ ...integForm, email_from: e.target.value })}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="gold"
                    onClick={async () => {
                      const payload: Record<string, string> = {};
                      if (integForm.resend_api_key) payload.resend_api_key = integForm.resend_api_key;
                      if (integForm.email_from) payload.email_from = integForm.email_from;
                      await apiFetch("/system/integrations", {
                        method: "POST",
                        body: JSON.stringify(payload),
                      });
                      setIntegForm({ resend_api_key: "", email_from: "" });
                      push({ title: "League Email Settings Saved!", variant: "success" });
                      refetchIntegrations();
                    }}
                  >
                    Save Resend Settings
                  </Button>

                  <Input
                    type="email"
                    className="max-w-xs"
                    placeholder="Send test email via Resend..."
                    value={testEmailAddr}
                    onChange={(e) => setTestEmailAddr(e.target.value)}
                  />
                  <Button
                    variant="primary"
                    onClick={async () => {
                      if (!testEmailAddr) return;
                      const res = await apiFetch<any>("/system/test-email", {
                        method: "POST",
                        body: JSON.stringify({ to_email: testEmailAddr }),
                      });
                      push({ title: `Email ${res.status}`, description: res.detail || `Sent via ${res.mode}`, variant: res.status === "sent" ? "success" : "info" });
                      refetchIntegrations();
                    }}
                  >
                    Send Test Email
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
              {(integrations?.recent_emails || []).map((em: any, idx: number) => (
                <div key={idx} className="surface-inset flex items-center justify-between rounded px-3 py-2">
                  <div>
                    <strong className="text-theme-primary">{em.subject}</strong> → <span className="text-sky-500">{em.to}</span>
                  </div>
                  <StatusPill status={em.status} />
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* ORGANISATION ADMIN: SUBSCRIPTION, RENEWALS & ADD-ONS */}
      {tab === "billing" && isOrgAdmin && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card glow className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase text-theme-primary">
                <CreditCard className="h-5 w-5 text-amber-500" /> Active Organisation Subscription
              </h2>
            </div>

            {(subStatus?.entitlements?.is_active || subStatus?.has_active_subscription || entitlements?.is_active) ? (
              <div className="surface-inset rounded-xl p-4 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-theme-muted">Active Edition</span>
                  <strong className="text-theme-primary">
                    {subStatus?.entitlements?.edition?.name || entitlements?.edition?.name || subStatus?.license?.plan_name || "Active Plan"}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-theme-muted">Status</span>
                  <span className="uppercase font-semibold text-emerald-500">
                    {subStatus?.entitlements?.subscription_status || entitlements?.subscription_status || subStatus?.license?.status || "active"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-theme-muted">Organisation</span>
                  <span className="text-theme-primary font-medium">
                    {subStatus?.entitlements?.organisation_name || entitlements?.organisation_name || user?.organisation_name || "CricPulse"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-theme-muted">Expires In</span>
                  <span className="font-mono text-amber-500 font-bold">
                    {subStatus?.entitlements?.days_remaining ?? entitlements?.days_remaining ?? subStatus?.license?.days_remaining ?? 0} days
                  </span>
                </div>
                <div className="pt-2 border-t border-[var(--border-color)] space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-theme-muted">Active Add-Ons</span>
                    <span className="font-semibold text-theme-primary">
                      {(subStatus?.entitlements?.active_addons || entitlements?.active_addons || []).length || "None"}
                    </span>
                  </div>
                  {(subStatus?.entitlements?.active_addons || entitlements?.active_addons || []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(subStatus?.entitlements?.active_addons || entitlements?.active_addons || []).map((ad: any) => {
                        const code = typeof ad === "string" ? ad : ad.code;
                        const label = typeof ad === "string" ? ad : (ad.name || ad.code);
                        return (
                          <span key={code} className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] text-indigo-400">
                            {label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-500">
                No active subscription found for this organisation. Choose a plan or add-on module in Billing &amp; Plan.
              </div>
            )}
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase text-theme-primary">
              <TrendingUp className="h-5 w-5 text-sky-500" /> Renew Plan, Upgrade &amp; Add-Ons
            </h2>
            <p className="text-xs text-theme-muted">
              Renew your current edition, switch plans, or bundle independent add-on modules using our smart subscription cart (checks overlapping features &amp; prerequisites automatically before checkout).
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link to="/settings?tab=billing">
                <Button variant="gold">
                  <RefreshCw className="h-4 w-4" /> Renew / Upgrade Plan
                </Button>
              </Link>
              <Link to="/settings?tab=billing#addons">
                <Button variant="outline">
                  <Plus className="h-4 w-4" /> Browse Add-On Modules
                </Button>
              </Link>
            </div>

            <details className="pt-3 border-t border-[var(--border-color)] text-xs text-theme-muted">
              <summary className="cursor-pointer select-none font-medium text-theme-secondary hover:text-theme-primary">
                Offline / Legacy License Key Recovery (Optional)
              </summary>
              <form onSubmit={handleActivateLicense} className="mt-3 flex flex-wrap gap-2">
                <Input
                  placeholder="e.g. CRIC-DIST-XXXX-XXXX"
                  value={licenseInput}
                  onChange={(e) => setLicenseInput(e.target.value)}
                  className="max-w-xs"
                  required
                />
                <Button type="submit" size="sm" variant="outline">
                  <Key className="h-3.5 w-3.5" /> Apply Key
                </Button>
              </form>
            </details>
          </Card>
        </div>
      )}

      {/* ORGANISATION ADMIN: INTERACTIVE DEMONSTRATIVE USER GUIDE */}
      {tab === "guide" && isOrgAdmin && <SuperAdminUserGuide />}
    </div>
  );
}
