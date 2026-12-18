import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Gavel, Globe, Plus, Shield, UserCheck, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, StatusPill } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import type { Team } from "@/types";

export function TeamDashboardPage() {
  const { user } = useAuthStore();
  const { hasFeature } = useEntitlementStore();
  const { push } = useToastStore();
  const { state, connect } = useAuctionStore();
  const biddingEntitled = hasFeature("auction_engine");

  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(user?.team_id ?? null);
  const [bidderForm, setBidderForm] = useState({ bidder_name: "", email: "", phone: "", password: "" });
  const [biddingBusy, setBiddingBusy] = useState(false);

  const { data: teams = [] } = useQuery({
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
    if (teamDetail?.tournament_id && biddingEntitled) {
      connect(teamDetail.tournament_id);
    }
  }, [teamDetail?.tournament_id, biddingEntitled, connect]);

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
      <Card className="p-8 text-center text-theme-secondary">
        No franchise team linked to your account yet.
      </Card>
    );
  }

  const showAuctionPortal = biddingEntitled;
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
      <Card className="p-6 space-y-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <TeamCrest
              shortName={teamDetail.short_name}
              logoUrl={teamDetail.logo_url}
              primaryColor={teamDetail.primary_color}
              size="lg"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-theme-primary">{teamDetail.name}</h1>
                <StatusPill status={teamDetail.status} />
              </div>
              <p className="text-xs text-theme-muted mt-0.5">
                Owner: {teamDetail.owner_name} · {teamDetail.city} · Code: {teamDetail.team_code}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {(user?.role_name === "super_admin" || user?.role_name === "org_admin") && teams.length > 1 && (
              <select
                className="theme-input h-10 rounded-lg border px-3 text-sm"
                value={teamDetail.id}
                onChange={(e) => setSelectedTeamId(Number(e.target.value))}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            )}
          </div>
        </div>

        {showAuctionPortal && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="surface-inset rounded-xl p-4">
              <div className="text-xs text-theme-muted">Initial Purse</div>
              <div className="mt-1 font-mono text-xl font-bold text-theme-primary">{formatINR(teamDetail.initial_purse)}</div>
            </div>
            <div className="surface-inset rounded-xl p-4">
              <div className="text-xs text-theme-muted">Remaining Purse</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400">{formatINR(teamDetail.remaining_purse)}</div>
            </div>
            <div className="surface-inset rounded-xl p-4">
              <div className="text-xs text-theme-muted">Amount Spent</div>
              <div className="mt-1 font-mono text-xl font-bold text-amber-600 dark:text-amber-400">{formatINR(teamDetail.spent_purse)}</div>
            </div>
            <div className="surface-inset rounded-xl p-4">
              <div className="text-xs text-theme-muted">Squad Slots</div>
              <div className="mt-1 font-mono text-xl font-bold text-sky-600 dark:text-sky-400">
                {teamDetail.players_count} / {state?.settings?.max_squad_size ?? 18}
                <span className="ml-2 text-xs text-theme-muted">
                  ({Math.max(0, (state?.settings?.max_squad_size ?? 18) - teamDetail.players_count)} left)
                </span>
              </div>
            </div>
          </div>
        )}
      </Card>

      {showAuctionPortal ? (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2 p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-xl font-bold text-theme-primary">
                  <Gavel className="h-5 w-5 text-amber-500" /> Live Team Bidding Pad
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
                      <div className="font-mono text-xs text-sky-600 dark:text-sky-400">{state.current_player.player_code}</div>
                      <div className="font-display text-2xl font-bold text-theme-primary">{state.current_player.full_name}</div>
                      <div className="text-xs text-theme-secondary">
                        {state.current_player.primary_role} · Base: {formatINR(state.current_player.base_price)}
                      </div>
                      <div className="mt-2 font-mono text-lg font-bold text-amber-600 dark:text-amber-400">
                        {state.current_bid ? `Current Bid: ${formatINR(state.current_bid)}` : "Opening Bid Open"}
                      </div>
                      {state.current_bidder_team && (
                        <div className="text-xs text-theme-secondary">
                          Highest Bidder:{" "}
                          <strong className={isHighestBidder ? "text-emerald-600 dark:text-emerald-400" : "text-theme-primary"}>
                            {state.current_bidder_team.name} {isHighestBidder ? "(You)" : ""}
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
                        ? "Holding Highest Bid"
                        : teamDetail.remaining_purse < nextAmount
                        ? "Insufficient Purse"
                        : `Bid ${formatINR(nextAmount)}`}
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="py-8 text-center text-sm text-theme-muted">
                  Waiting for the auctioneer to place the next player on the block.
                </p>
              )}
            </Card>

            <Card className="p-6 space-y-4">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold text-theme-primary">
                <UserCheck className="h-5 w-5 text-sky-500" /> Authorised Bidders
              </h2>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {(teamDetail.bidders || []).map((b) => (
                  <div key={b.id} className="surface-inset flex items-center justify-between rounded-lg px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-theme-primary truncate">{b.bidder_name}</div>
                      <div className="text-theme-muted truncate">{b.email}</div>
                    </div>
                    <Button size="sm" variant={b.is_active ? "success" : "outline"} onClick={() => toggleBidder(b.id)}>
                      {b.is_active ? "Active" : "Inactive"}
                    </Button>
                  </div>
                ))}
              </div>
              {(user?.role_name === "team" || user?.role_name === "super_admin") && (
                <form onSubmit={handleNominateBidder} className="space-y-2 border-t border-[var(--border-color)] pt-3">
                  <div className="text-xs font-semibold text-theme-secondary">Nominate Bidder</div>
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

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2 p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-xl font-bold text-theme-primary">
                  <Shield className="h-5 w-5 text-indigo-500" /> Purchased Squad ({teamDetail.squad?.length ?? 0})
                </h2>
                <div className="flex flex-wrap gap-2 text-xs">
                  {Object.entries(roleCounts).map(([r, c]) => (
                    <span key={r} className="surface-inset rounded-full px-2.5 py-0.5 text-theme-secondary">
                      {r}: <strong className="text-sky-600 dark:text-sky-400">{c}</strong>
                    </span>
                  ))}
                </div>
              </div>

              {!teamDetail.squad || teamDetail.squad.length === 0 ? (
                <p className="py-10 text-center text-sm text-theme-muted">No players acquired yet.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {teamDetail.squad.map((sp) => (
                    <div key={sp.squad_id} className="surface-inset flex items-center justify-between rounded-xl p-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <PlayerAvatar name={sp.full_name} photoUrl={sp.photo_url} size="sm" />
                        <div className="min-w-0">
                          <div className="font-semibold text-theme-primary truncate">{sp.full_name}</div>
                          <div className="text-xs text-theme-muted">{sp.primary_role} · {sp.player_code}</div>
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400 shrink-0">{formatINR(sp.purchase_price)}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-6">
              <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold text-theme-primary">
                <Wallet className="h-5 w-5 text-emerald-500" /> Purse Ledger
              </h2>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {(teamDetail.purse_transactions || []).map((tx: any) => (
                  <div key={tx.id} className="surface-inset rounded-lg p-2.5 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span className="capitalize text-sky-600 dark:text-sky-400">{tx.transaction_type.replace(/_/g, " ")}</span>
                      <span className="font-mono text-theme-primary">{formatINR(tx.amount)}</span>
                    </div>
                    <div className="mt-1 text-theme-muted">{tx.description}</div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      ) : (
        /* Non-bidding organisation view: Team squad summary + Public tournament page link */
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold text-theme-primary">
              <Shield className="h-5 w-5 text-emerald-500" /> Team Squad ({teamDetail.squad?.length ?? 0})
            </h2>
            {teamDetail.tournament_id && (
              <Link to={`/tournament/${teamDetail.tournament_id}`}>
                <Button variant="primary" size="sm">
                  <Globe className="h-4 w-4" /> Public Match Hub
                </Button>
              </Link>
            )}
          </div>
          {!teamDetail.squad || teamDetail.squad.length === 0 ? (
            <p className="py-8 text-center text-sm text-theme-muted">No players assigned to this squad yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {teamDetail.squad.map((sp) => (
                <div key={sp.squad_id} className="surface-inset flex items-center gap-3 rounded-xl p-3">
                  <PlayerAvatar name={sp.full_name} photoUrl={sp.photo_url} size="sm" />
                  <div className="min-w-0">
                    <div className="font-semibold text-theme-primary truncate">{sp.full_name}</div>
                    <div className="text-xs text-theme-muted">{sp.primary_role} · {sp.player_code}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
