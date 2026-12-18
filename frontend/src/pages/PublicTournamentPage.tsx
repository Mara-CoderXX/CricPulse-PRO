import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Gavel, Globe, Shield, Trophy } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { Badge, Button, Card } from "@/components/ui/Primitives";

export function PublicTournamentPage() {
  const { tournamentId = "1" } = useParams();
  const [section, setSection] = useState<"matches" | "auction">("matches");

  const { data, isLoading, error } = useQuery({
    queryKey: ["public-tournament", tournamentId],
    queryFn: () => apiFetch<any>(`/public/tournaments/${tournamentId}`),
  });

  if (isLoading) return <div className="p-8 text-center text-sm text-theme-muted">Loading public tournament portal...</div>;
  if (error || !data) {
    return (
      <Card className="mx-auto max-w-lg p-8 text-center space-y-2">
        <Globe className="h-8 w-8 mx-auto text-theme-muted" />
        <h1 className="font-display text-xl font-bold text-theme-primary">Tournament Unavailable</h1>
        <p className="text-sm text-theme-muted">This public tournament page is either disabled or does not exist.</p>
      </Card>
    );
  }

  const t = data.tournament;
  const biddingEnabled = Boolean(data.module_flags?.bidding ?? (data.auction_results?.length > 0));
  const matchEnabled = Boolean(data.module_flags?.match ?? true);
  const activeView = !matchEnabled && biddingEnabled ? "auction" : section;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <Card className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Badge variant="live">{t.tournament_format} · {t.season}</Badge>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-theme-primary mt-2">
              {t.name}
            </h1>
            <p className="text-sm text-theme-muted mt-1">
              {t.city}{t.venue ? ` · ${t.venue}` : ""} · Status: <span className="capitalize">{t.status}</span>
            </p>
          </div>
          <div className="grid grid-cols-3 gap-4 text-center">
            <div className="surface-inset rounded-lg px-4 py-2">
              <div className="font-mono text-2xl font-bold text-sky-500">{data.teams?.length ?? 0}</div>
              <div className="text-xs text-theme-muted">Teams</div>
            </div>
            <div className="surface-inset rounded-lg px-4 py-2">
              <div className="font-mono text-2xl font-bold text-emerald-500">{data.players?.length ?? 0}</div>
              <div className="text-xs text-theme-muted">Players</div>
            </div>
            <div className="surface-inset rounded-lg px-4 py-2">
              <div className="font-mono text-2xl font-bold text-amber-500">{data.matches?.length ?? 0}</div>
              <div className="text-xs text-theme-muted">Fixtures</div>
            </div>
          </div>
        </div>

        {/* Clean separation between Match Centre & Auction Results on public portal */}
        {matchEnabled && biddingEnabled && (
          <div className="flex flex-wrap gap-2 border-t border-[var(--border-color)] pt-4">
            <Button
              size="sm"
              variant={activeView === "matches" ? "success" : "outline"}
              onClick={() => setSection("matches")}
            >
              <Trophy className="h-3.5 w-3.5" /> Match Centre &amp; Points Table
            </Button>
            <Button
              size="sm"
              variant={activeView === "auction" ? "primary" : "outline"}
              onClick={() => setSection("auction")}
            >
              <Gavel className="h-3.5 w-3.5" /> Auction Floor &amp; Purses
            </Button>
          </div>
        )}
      </Card>

      {activeView === "matches" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5 overflow-x-auto">
              <h2 className="font-display text-lg font-bold text-theme-primary flex items-center gap-2 mb-3">
                <Trophy className="h-4 w-4 text-amber-500" /> Points Table
              </h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-color)] text-theme-muted text-left">
                    <th className="py-2">Team</th>
                    <th className="py-2 text-center">P</th>
                    <th className="py-2 text-center">W</th>
                    <th className="py-2 text-center">L</th>
                    <th className="py-2 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.points_table || []).map((row: any) => (
                    <tr key={row.team_id} className="border-b border-[var(--border-color)]/50">
                      <td className="py-2 font-semibold text-theme-primary">{row.team_name}</td>
                      <td className="py-2 text-center font-mono">{row.played}</td>
                      <td className="py-2 text-center font-mono text-emerald-500 font-semibold">{row.won}</td>
                      <td className="py-2 text-center font-mono text-rose-500">{row.lost}</td>
                      <td className="py-2 text-right font-mono font-bold text-amber-500">{row.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card className="p-5 space-y-3">
              <h2 className="font-display text-lg font-bold text-theme-primary">Fixtures &amp; Results</h2>
              {(data.matches || []).length === 0 ? (
                <p className="text-sm text-theme-muted">No matches scheduled yet.</p>
              ) : (
                data.matches.map((m: any) => (
                  <div key={m.id} className="surface-inset rounded-lg p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-theme-primary">
                        {m.team_a} vs {m.team_b}
                      </span>
                      <Badge variant={m.status === "live" ? "live" : "default"}>{m.status}</Badge>
                    </div>
                    {m.result_summary && <div className="text-emerald-600 dark:text-emerald-400 font-medium mt-1">{m.result_summary}</div>}
                  </div>
                ))
              )}
            </Card>
          </div>

          <Card className="p-5">
            <h2 className="font-display text-lg font-bold text-theme-primary flex items-center gap-2 mb-3">
              <Shield className="h-4 w-4 text-sky-500" /> Participating Teams
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              {(data.teams || []).map((team: any) => (
                <div key={team.id} className="surface-inset rounded-lg p-3">
                  <div className="font-bold text-sm text-theme-primary">{team.name}</div>
                  <div className="text-xs text-theme-muted mt-0.5">
                    Squad: {team.squad_count} players
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {activeView === "auction" && biddingEnabled && (
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-display text-lg font-bold text-theme-primary flex items-center gap-2 mb-3">
              <Shield className="h-4 w-4 text-sky-500" /> Franchise Purses
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              {(data.teams || []).map((team: any) => (
                <div key={team.id} className="surface-inset rounded-lg p-3">
                  <div className="font-bold text-sm text-theme-primary">{team.name}</div>
                  <div className="text-xs text-theme-muted mt-0.5 font-mono">
                    {team.squad_count} bought · Remaining: {formatINR(team.remaining_purse, true)}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="font-display text-lg font-bold text-theme-primary flex items-center gap-2 mb-3">
              <Gavel className="h-4 w-4 text-amber-500" /> Public Auction Results
            </h2>
            {(data.auction_results || []).length === 0 ? (
              <p className="text-sm text-theme-muted">No auction bids finalised yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {data.auction_results.slice(0, 24).map((r: any, idx: number) => (
                  <div key={idx} className="surface-inset rounded-lg p-3 flex justify-between items-center gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-theme-primary truncate">{r.player_name}</div>
                      <div className="text-theme-muted truncate">{r.team_name || "Unsold"}</div>
                    </div>
                    <div className="font-mono font-bold text-amber-600 dark:text-amber-400 shrink-0">
                      {r.status === "sold" ? formatINR(r.sold_price) : "UNSOLD"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
