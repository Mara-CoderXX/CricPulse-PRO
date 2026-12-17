import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink, Radio, Tv } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Select } from "@/components/ui/Primitives";
import type { Tournament } from "@/types";

export function BroadcastControlPage() {
  const { push } = useToastStore();
  const { state, connect } = useAuctionStore();
  const [tournamentId, setTournamentId] = useState(1);
  const [overlayTeamId, setOverlayTeamId] = useState<number | "">("");

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  useEffect(() => {
    connect(tournamentId);
  }, [tournamentId, connect]);

  const setScene = async (scene: string) => {
    try {
      await apiFetch(`/auction/${tournamentId}/overlay`, {
        method: "POST",
        body: JSON.stringify({
          active_overlay: scene,
          overlay_team_id: overlayTeamId ? Number(overlayTeamId) : null,
        }),
      });
      push({ title: `OBS Scene Switched: ${scene.toUpperCase()}`, variant: "info" });
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const baseUrl = window.location.origin;
  const overlays = [
    { key: "intro", title: "Overlay 1: Player Introduction", path: `/overlay/${tournamentId}/intro` },
    { key: "live", title: "Overlay 2: Live Bidding", path: `/overlay/${tournamentId}/live` },
    { key: "sold", title: "Overlay 3: SOLD Animation", path: `/overlay/${tournamentId}/sold` },
    { key: "unsold", title: "Overlay 4: UNSOLD Animation", path: `/overlay/${tournamentId}/unsold` },
    {
      key: "team",
      title: "Overlay 5: Team Dashboard",
      path: overlayTeamId ? `/overlay/${tournamentId}/team/${overlayTeamId}` : `/overlay/${tournamentId}/team`,
    },
    { key: "summary", title: "Overlay 6: Auction Summary", path: `/overlay/${tournamentId}/summary` },
  ];

  const copyUrl = (path: string) => {
    navigator.clipboard.writeText(`${baseUrl}${path}`);
    push({ title: "OBS URL Copied", description: `${baseUrl}${path}`, variant: "success" });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-3xl font-bold uppercase tracking-wider text-theme-primary">
            <Radio className="h-7 w-7 text-sky-500" /> Broadcast &amp; OBS Studio Control
          </h1>
          <p className="text-xs text-theme-muted">
            Transparent 16:9 WebSocket-driven browser sources for OBS Studio (1920x1080)
          </p>
        </div>

        <Select className="w-60" value={tournamentId} onChange={(e) => setTournamentId(Number(e.target.value))}>
          {tournaments.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </Select>
      </div>

      <Card glow className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold uppercase text-theme-primary">Active Broadcast Scene Switcher</h2>
            <p className="text-xs text-theme-muted">Current Active Scene: <strong className="text-sky-500 uppercase">{state?.active_overlay || "live"}</strong></p>
          </div>
          <Select className="w-56" value={overlayTeamId} onChange={(e) => setOverlayTeamId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Spotlight Team (Auto / First)</option>
            {(state?.teams || []).map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {overlays.map((o) => (
            <Button
              key={o.key}
              variant={state?.active_overlay === o.key ? "gold" : "outline"}
              onClick={() => setScene(o.key)}
            >
              {o.key.toUpperCase()}
            </Button>
          ))}
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {overlays.map((o) => (
          <Card key={o.key} className="p-5 space-y-3">
            <div className="flex items-center gap-2 font-display text-lg font-bold text-theme-primary">
              <Tv className="h-4 w-4 text-purple-500" /> {o.title}
            </div>
            <div className="surface-inset rounded-lg p-2.5 font-mono text-xs text-sky-500 break-all">
              {baseUrl}{o.path}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" className="flex-1" onClick={() => copyUrl(o.path)}>
                <Copy className="h-3.5 w-3.5" /> Copy OBS URL
              </Button>
              <a href={o.path} target="_blank" rel="noreferrer">
                <Button size="sm" variant="outline">
                  <ExternalLink className="h-3.5 w-3.5" /> Preview
                </Button>
              </a>
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-6 space-y-2 text-xs text-theme-secondary">
        <h3 className="font-display text-base font-bold uppercase text-theme-primary">Quick OBS Studio Setup</h3>
        <ol className="list-decimal list-inside space-y-1">
          <li>In OBS Studio, click <strong>Sources → + → Browser</strong>.</li>
          <li>Paste any Overlay URL above, set Width to <strong>1920</strong> and Height to <strong>1080</strong>.</li>
          <li>Leave Custom CSS empty — all overlays automatically render with a transparent background.</li>
          <li>Enable <em>Refresh browser when scene becomes active</em> (optional); WebSocket auto-reconnects instantaneously.</li>
        </ol>
      </Card>
    </div>
  );
}
