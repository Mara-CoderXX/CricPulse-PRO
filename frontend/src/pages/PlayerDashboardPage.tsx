import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, Trophy, Upload } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useToastStore } from "@/stores/useToastStore";
import { Card, StatusPill } from "@/components/ui/Primitives";
import { PlayerAvatar } from "@/components/BroadcastCards";
import type { Player } from "@/types";

export function PlayerDashboardPage() {
  const { user } = useAuthStore();
  const { hasFeature } = useEntitlementStore();
  const { push } = useToastStore();
  const biddingEntitled = hasFeature("auction_engine");

  const { data: player, refetch } = useQuery({
    queryKey: ["my-player", user?.player_id],
    queryFn: () => apiFetch<Player>(`/players/${user?.player_id}`),
    enabled: !!user?.player_id,
    refetchInterval: 10000,
  });

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !player) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      await apiFetch(`/players/${player.id}/photo`, { method: "POST", body: fd });
      push({ title: "Photograph Updated", variant: "success" });
      refetch();
    } catch (err: any) {
      push({ title: "Upload Failed", description: err.message, variant: "error" });
    }
  };

  if (!player) {
    return (
      <Card className="p-8 text-center text-slate-300">
        No player registration profile found for this account.
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card glow className="p-6 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-5">
            <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} role={player.primary_role} size="lg" />
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-3xl font-bold text-theme-primary">{player.full_name}</h1>
                <StatusPill status={player.status} />
              </div>
              <div className="mt-1 font-mono text-xs text-sky-500">
                {player.player_code} · Reg: {player.registration_code}
              </div>
              <p className="mt-1 text-sm text-theme-secondary">
                {player.primary_role} · {player.batting_style} · {player.city}
              </p>
              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs font-medium text-theme-primary hover:border-sky-500">
                <Upload className="h-3.5 w-3.5 text-sky-500" /> Upload Photo
                <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
              </label>
            </div>
          </div>

          {player.qr_code_path && (
            <div className="flex flex-col items-center">
              <img src={player.qr_code_path} alt="Player QR" className="h-28 w-28 rounded-xl bg-white p-1.5" />
              <span className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">Auction Pass QR</span>
            </div>
          )}
        </div>

        {biddingEntitled && (
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="surface-inset rounded-xl p-4">
              <div className="text-xs text-theme-muted">Assigned Base Price</div>
              <div className="mt-1 font-mono text-2xl font-bold text-sky-600 dark:text-sky-400">{formatINR(player.base_price)}</div>
            </div>
            <div className="surface-inset rounded-xl p-4">
              <div className="text-xs text-theme-muted">Category</div>
              <div className="mt-1 font-display text-xl font-bold text-theme-primary">
                {player.category_name || player.preferred_category || "Standard Pool"}
              </div>
            </div>
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
              <div className="text-xs text-amber-700 dark:text-amber-300">Auction Outcome</div>
              {player.status === "sold" ? (
                <div className="mt-1 flex items-center gap-2 font-display text-xl font-bold text-amber-700 dark:text-amber-300">
                  <Trophy className="h-5 w-5" />
                  {player.sold_team_name} · {formatINR(player.sold_price)}
                </div>
              ) : (
                <div className="mt-1 font-display text-xl font-bold capitalize text-theme-primary">{player.status}</div>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
          <Award className="h-5 w-5 text-purple-500" /> Verified Career Statistics
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Object.entries(player.stats_json || {}).map(([k, v]) => (
            <div key={k} className="surface-inset rounded-lg p-3">
              <div className="text-[10px] uppercase tracking-wider text-theme-muted">{k.replace(/_/g, " ")}</div>
              <div className="mt-1 font-mono text-lg font-bold text-theme-primary">{String(v)}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
