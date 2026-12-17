import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gavel, Plus, Shield, UserCheck, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import type { Team } from "@/types";

export function TeamDashboardPage() {
  const { user } = useAuthStore();
  const { push } = useToastStore();
  const { state, connect } = useAuctionStore();
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(user?.team_id ?? null);
  const [bidderForm, setBidderForm] = useState({ bidder_name: "", email: "", phone: "", password: "" });
  const [biddingBusy, setBiddingBusy] = useState(false);

  const { data: teams = [], refetch: refetchTeams } = useQuery({
    queryKey: ["teams-portal"],
    queryFn: () => apiFetch<Team[]>("/teams"),
  });

  const activeTeamId = selectedTeamId || user?.team_id || teams[0]?.id;
  const { data: teamDetail, refetch: refetchTeamDetail } = useQuery({
    queryKey: ["team-detail", activeTeamId],
    queryFn: () => apiFetch<Team & { purse_transactions?: any[] }>(`/teams/${activeTeamId}`),
    enabled: !!activeTeamId,
    refetchInterval: 8000,
  });

  useEffect(() => {
    if (teamDetail?.tournament_id) {
      connect(teamDetail.tournament_id);
    }
  }, [teamDetail?.tournament_id, connect]);

  const handlePlaceBid = async () => {
    if (!teamDetail || !state) return;
    setBiddingBusy(true);
    try {
      await apiFetch(`/auction/${teamDetail.tournament_id}/bid`, {
        method: "POST",
        body: JSON.stringify({
          team_id: teamDetail.id,
          client_request_id: `${teamDetail.id}_${state.current_player?.id}_${Date.now()}`,
        }),
      });
      push({ title: "Bid Placed!", description: `${teamDetail.short_name} bid ${formatINR(state.next_bid_amount)}`, variant: "gold" });
      refetchTeamDetail();
    } catch (err: any) {
      push({ title: "Bid Rejected", description: err.message, variant: "error" });
    } finally {
      setBiddingBusy(false);
    }
  };

  const handleNominateBidder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamDetail) return;
    try {
      await apiFetch(`/teams/${teamDetail.id}/bidders`, {
        method: "POST",
        body: JSON.stringify(bidderForm),
      });
      push({ title: "Authorised Bidder Nominated", variant: "success" });
      setBidderForm({ bidder_name: "", email: "", phone: "", password: "" });
      refetchTeamDetail();
    } catch (err: any) {
      push({ title: "Failed", description: err.message, variant: "error" });
    }
  };

  const toggleBidder = async (bidderId: number) => {
    if (!teamDetail) return;
    await apiFetch(`/teams/${teamDetail.id}/bidders/${bidderId}/toggle`, { method: "PATCH" });
    refetchTeamDetail();
  };

  if (!teamDetail) {
    return (
      <Card className="p-8 text-center text-slate-300">
        No franchise team linked to your account yet.
      </Card>
    );
  }

  const isHighestBidder = state?.current_bidder_team?.id === teamDetail.id;
  const nextAmount = state?.next_bid_amount ?? 0;
  const canBid =
    state?.status === "live" &&
    !!state?.current_player &&
    !isHighestBidder &&
    teamDetail.status === "approved" &&
    teamDetail.remaining_purse >= nextAmount;

  const roleCounts = (teamDetail.squad || []).reduce<Record<string, number>>((acc, p) => {
    acc[p.primary_role] = (acc[p.primary_role] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card glow className="p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <TeamCrest
              shortName={teamDetail.short_name}
              logoUrl={teamDetail.logo_url}
              primaryColor={teamDetail.primary_color}
              size="lg"
            />
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-3xl font-bold text-white">{teamDetail.name}</h1>
                <StatusPill status={teamDetail.status} />
              </div>
              <p className="text-xs text-slate-400">
                Owner: {teamDetail.owner_name} · {teamDetail.city} · Code: {teamDetail.team_code}
              </p>
            </div>
          </div>

          {user?.role_name === "super_admin" && teams.length > 1 && (
            <select
              className="h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white"
              value={teamDetail.id}
              onChange={(e) => setSelectedTeamId(Number(e.target.value))}
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          )}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-[11px] uppercase text-slate-400">Initial Purse</div>
            <div className="mt-1 font-mono text-xl font-bold text-white">{formatINR(teamDetail.initial_purse)}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-[11px] uppercase text-slate-400">Remaining Purse</div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-400">{formatINR(teamDetail.remaining_purse)}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-[11px] uppercase text-slate-400">Amount Spent</div>
            <div className="mt-1 font-mono text-xl font-bold text-amber-300">{formatINR(teamDetail.spent_purse)}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-[11px] uppercase text-slate-400">Squad Slots</div>
            <div className="mt-1 font-mono text-xl font-bold text-cyan-300">
              {teamDetail.players_count} / {state?.settings.max_squad_size ?? 18}
              <span className="ml-2 text-xs text-slate-400">
                ({Math.max(0, (state?.settings.max_squad_size ?? 18) - teamDetail.players_count)} left)
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* Live Bidding Console for Team Bidder / Owner */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card glow className="lg:col-span-2 p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-white">
              <Gavel className="h-5 w-5 text-amber-400" /> Live Team Bidding Pad
            </h2>
            <StatusPill status={state?.status || "idle"} />
          </div>

          {state?.current_player ? (
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <PlayerAvatar
                  name={state.current_player.full_name}
                  photoUrl={state.current_player.photo_url}
                  role={state.current_player.primary_role}
                  size="lg"
                />
                <div>
                  <div className="font-mono text-xs text-cyan-400">{state.current_player.player_code}</div>
                  <div className="font-display text-2xl font-bold text-white">{state.current_player.full_name}</div>
                  <div className="text-xs text-slate-300">
                    {state.current_player.primary_role} · Base: {formatINR(state.current_player.base_price)}
                  </div>
                  <div className="mt-2 font-mono text-lg font-bold text-amber-300">
                    {state.current_bid ? `Current Bid: ${formatINR(state.current_bid)}` : "Opening Bid Open"}
                  </div>
                  {state.current_bidder_team && (
                    <div className="text-xs text-slate-300">
                      Highest Bidder:{" "}
                      <strong className={isHighestBidder ? "text-emerald-400" : "text-white"}>
                        {state.current_bidder_team.name} {isHighestBidder ? "(YOU)" : ""}
                      </strong>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-center gap-3">
                <CountdownRing remaining={state.countdown_remaining} total={state.countdown_total} size={96} />
                <Button
                  variant={isHighestBidder ? "success" : "gold"}
                  size="xl"
                  className="w-full sm:w-56"
                  disabled={!canBid || biddingBusy}
                  onClick={handlePlaceBid}
                >
                  {isHighestBidder
                    ? "HOLDING HIGHEST BID"
                    : teamDetail.remaining_purse < nextAmount
                    ? "INSUFFICIENT PURSE"
                    : `BID ${formatINR(nextAmount)}`}
                </Button>
              </div>
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-slate-400">
              Waiting for the auctioneer to place the next player on the block.
            </p>
          )}
        </Card>

        {/* Authorised Bidders */}
        <Card className="p-6 space-y-4">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-white">
            <UserCheck className="h-5 w-5 text-cyan-400" /> Authorised Bidders
          </h2>
          <div className="space-y-2 max-h-44 overflow-y-auto">
            {(teamDetail.bidders || []).map((b) => (
              <div key={b.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
                <div>
                  <div className="font-semibold text-white">{b.bidder_name}</div>
                  <div className="text-[10px] text-slate-400">{b.email}</div>
                </div>
                <Button size="sm" variant={b.is_active ? "success" : "outline"} onClick={() => toggleBidder(b.id)}>
                  {b.is_active ? "Active" : "Inactive"}
                </Button>
              </div>
            ))}
          </div>
          {(user?.role_name === "team_owner" || user?.role_name === "super_admin") && (
            <form onSubmit={handleNominateBidder} className="space-y-2 border-t border-slate-800 pt-3">
              <div className="text-[11px] font-bold uppercase text-slate-300">Nominate Bidder</div>
              <Input placeholder="Full Name" value={bidderForm.bidder_name} onChange={(e) => setBidderForm({ ...bidderForm, bidder_name: e.target.value })} required />
              <Input type="email" placeholder="Email" value={bidderForm.email} onChange={(e) => setBidderForm({ ...bidderForm, email: e.target.value })} required />
              <Input type="password" placeholder="Login Password" value={bidderForm.password} onChange={(e) => setBidderForm({ ...bidderForm, password: e.target.value })} required minLength={6} />
              <Button type="submit" size="sm" variant="primary" className="w-full">
                <Plus className="h-3.5 w-3.5" /> Add Authorised Bidder
              </Button>
            </form>
          )}
        </Card>
      </div>

      {/* Squad & Category Distribution */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-white">
              <Shield className="h-5 w-5 text-purple-400" /> Purchased Squad ({teamDetail.squad?.length ?? 0})
            </h2>
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(roleCounts).map(([r, c]) => (
                <span key={r} className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-slate-300">
                  {r}: <strong className="text-cyan-300">{c}</strong>
                </span>
              ))}
            </div>
          </div>

          {!teamDetail.squad || teamDetail.squad.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">No players purchased yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {teamDetail.squad.map((sp) => (
                <div key={sp.squad_id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="flex items-center gap-3">
                    <PlayerAvatar name={sp.full_name} photoUrl={sp.photo_url} size="sm" />
                    <div>
                      <div className="font-semibold text-white">{sp.full_name}</div>
                      <div className="text-[11px] text-slate-400">{sp.primary_role} · {sp.player_code}</div>
                    </div>
                  </div>
                  <div className="font-mono text-sm font-bold text-amber-300">{formatINR(sp.purchase_price)}</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold uppercase text-white">
            <Wallet className="h-5 w-5 text-emerald-400" /> Purse Ledger
          </h2>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {(teamDetail.purse_transactions || []).map((tx: any) => (
              <div key={tx.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs">
                <div className="flex justify-between font-semibold">
                  <span className="uppercase text-cyan-300">{tx.transaction_type.replace(/_/g, " ")}</span>
                  <span className="font-mono text-white">{formatINR(tx.amount)}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{tx.description}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
