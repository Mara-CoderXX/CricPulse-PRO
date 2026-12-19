import React from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, Lock } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useActiveTournament } from "@/lib/useActiveTournament";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { Badge, Card } from "@/components/ui/Primitives";

export function AnalyticsPage() {
  const { hasFeature, entitlements } = useEntitlementStore();
  const entitled = hasFeature("player_analytics");
  const { tournamentId } = useActiveTournament(entitled);

  const { data, isLoading, error } = useQuery({
    queryKey: ["tournament-analytics", tournamentId],
    queryFn: () => apiFetch<any>(`/tournaments/${tournamentId}/analytics`),
    enabled: entitled && !!tournamentId,
  });

  if (!entitled) {
    return (
      <Card className="mx-auto max-w-xl p-8 text-center space-y-3">
        <Lock className="h-8 w-8 mx-auto text-amber-400" />
        <h1 className="font-display text-xl font-bold uppercase text-theme-primary">Player Analytics Module</h1>
        <p className="text-xs text-theme-muted">
          {entitlements?.unavailable_features?.player_analytics?.upgrade_suggestion ||
            "Player Analytics is available on League Edition+ or via independent add-on."}
        </p>
      </Card>
    );
  }

  if (isLoading) return <div className="p-8 text-center text-sm text-theme-muted">Computing tournament analytics...</div>;
  if (error) return <Card className="p-6 text-xs text-rose-400">Unable to load analytics: {(error as Error).message}</Card>;

  const dc = data?.data_completeness;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary flex items-center gap-2">
          <BarChart3 className="h-6 w-6 text-sky-400" /> Player Performance Analytics
        </h1>
        {dc && (
          <Badge variant={dc.is_complete ? "sold" : "default"}>
            {dc.matches_with_ball_data}/{dc.matches_total} matches scored ({dc.ball_events_count} balls)
          </Badge>
        )}
      </div>

      {dc?.limitation_notice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{dc.limitation_notice}</span>
        </div>
      )}

      <Card className="p-5 overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="border-b border-[var(--border-color)] text-theme-muted uppercase">
              <th className="py-2">Player</th>
              <th className="py-2">Role</th>
              <th className="py-2 text-right">Runs</th>
              <th className="py-2 text-right">Balls</th>
              <th className="py-2 text-right">4s / 6s</th>
              <th className="py-2 text-right">SR</th>
              <th className="py-2 text-right">Wkts</th>
              <th className="py-2 text-right">Econ</th>
            </tr>
          </thead>
          <tbody>
            {(data?.player_stats || []).length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-center text-theme-muted">
                  No scored ball events recorded yet.
                </td>
              </tr>
            ) : (
              data.player_stats.map((p: any) => (
                <tr key={p.player_id} className="border-b border-[var(--border-color)]/50">
                  <td className="py-2 font-semibold text-theme-primary">{p.full_name}</td>
                  <td className="py-2 uppercase text-theme-muted">{p.primary_role}</td>
                  <td className="py-2 text-right font-mono font-bold text-amber-400">{p.runs_scored}</td>
                  <td className="py-2 text-right font-mono">{p.balls_faced}</td>
                  <td className="py-2 text-right font-mono">{p.fours} / {p.sixes}</td>
                  <td className="py-2 text-right font-mono">{p.strike_rate ?? "—"}</td>
                  <td className="py-2 text-right font-mono text-emerald-400">{p.wickets}</td>
                  <td className="py-2 text-right font-mono">{p.economy ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
