import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Camera,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Lightbulb,
  Monitor,
  Radio,
  Square,
  Tv,
  Video,
  Youtube,
} from "lucide-react";
import { apiFetch, getAuthToken } from "@/lib/api";
import { formatINR, getWsUrl } from "@/lib/utils";
import { useAuctionStore } from "@/stores/useAuctionStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input, Select, StatusPill } from "@/components/ui/Primitives";
import type { Tournament } from "@/types";

export function BroadcastControlPage() {
  const { push } = useToastStore();
  const { state, connect } = useAuctionStore();
  const [tournamentId, setTournamentId] = useState(1);
  const [overlayTeamId, setOverlayTeamId] = useState<number | "">("");

  // Camera & Compositor refs/state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const rtmpWsRef = useRef<WebSocket | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const [sourceMode, setSourceMode] = useState<"backdrop" | "camera" | "screen" | "image">("backdrop");
  const [customImage, setCustomImage] = useState<HTMLImageElement | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [captureWarning, setCaptureWarning] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  // RTMP Streaming state (YouTube / Instagram / Facebook / Custom)
  const [searchParams] = useSearchParams();
  const initialCtx = searchParams.get("context") === "match" ? "match" : "auction";
  const [platform, setPlatform] = useState("youtube");
  const [rtmpBase, setRtmpBase] = useState("rtmp://a.rtmp.youtube.com/live2/");
  const [streamKey, setStreamKey] = useState("");
  const [broadcastContext, setBroadcastContext] = useState<"auction" | "match">(initialCtx);
  const [selectedEnv, setSelectedEnv] = useState<string>(initialCtx === "match" ? "outdoor_daylight" : "indoor_studio");
  const [selectedMatchId, setSelectedMatchId] = useState<number>(0);
  const [matchOverlayMode, setMatchOverlayMode] = useState<"score_bug" | "between_overs" | "scorecard" | "stinger" | "clean_feed">("score_bug");
  const [matchStinger, setMatchStinger] = useState<{ title: string; detail: string; color: string } | null>(null);
  const [networkAdvisory, setNetworkAdvisory] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatusMsg, setStreamStatusMsg] = useState<string | null>(null);
  const [showObsFallback, setShowObsFallback] = useState(false);
  const lastBallIdRef = useRef<number | null>(null);

  const latestCtxRef = useRef(broadcastContext);
  latestCtxRef.current = broadcastContext;
  const latestEnvRef = useRef(selectedEnv);
  latestEnvRef.current = selectedEnv;
  const latestMatchSceneRef = useRef(matchOverlayMode);
  latestMatchSceneRef.current = matchOverlayMode;
  const latestStingerRef = useRef(matchStinger);
  latestStingerRef.current = matchStinger;
  const overlayTeamIdRef = useRef(overlayTeamId);
  overlayTeamIdRef.current = overlayTeamId;
  const animStateRef = useRef<{ sceneKey: string; sceneAt: number; bidKey: string; bidAt: number }>({
    sceneKey: "",
    sceneAt: performance.now(),
    bidKey: "",
    bidAt: performance.now(),
  });

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const { data: capabilities } = useQuery({
    queryKey: ["broadcast-capabilities"],
    queryFn: () => apiFetch<any>("/broadcast/capabilities"),
  });

  const entitledContexts: string[] | undefined = capabilities?.entitled_contexts;
  const canAuctionCast = entitledContexts ? entitledContexts.includes("auction") : false;
  const canMatchCast = entitledContexts ? entitledContexts.includes("match") : false;

  const { data: tournamentMatches = [] } = useQuery({
    queryKey: ["broadcast-matches", tournamentId],
    queryFn: () => apiFetch<any[]>(`/matches?tournament_id=${tournamentId}`),
    enabled: canMatchCast,
    refetchInterval: broadcastContext === "match" ? 5000 : false,
  });

  const activeMatch = tournamentMatches.find((m: any) => m.id === selectedMatchId) || tournamentMatches[0] || null;
  const latestMatchRef = useRef<any>(activeMatch);
  latestMatchRef.current = activeMatch;

  // Auto-trigger 3.2s animated canvas stinger when live ball event is 4 / 6 / Wicket
  useEffect(() => {
    const inns = activeMatch?.innings || [];
    const inn = inns.find((i: any) => !i.is_completed) || inns[inns.length - 1];
    const lb = inn?.last_ball;
    if (!lb?.id || lb.id === lastBallIdRef.current) return;
    if (lastBallIdRef.current !== null) {
      if (lb.is_wicket) {
        setMatchStinger({ title: "WICKET!", detail: lb.commentary_text || "Dismissal!", color: "#E11D48" });
      } else if (lb.runs_off_bat === 6) {
        setMatchStinger({ title: "MAXIMUM SIX!", detail: lb.commentary_text || "6 Runs!", color: "#F59E0B" });
      } else if (lb.runs_off_bat === 4) {
        setMatchStinger({ title: "BOUNDARY FOUR!", detail: lb.commentary_text || "4 Runs!", color: "#10B981" });
      }
    }
    lastBallIdRef.current = lb.id;
  }, [activeMatch]);

  useEffect(() => {
    if (!matchStinger) return;
    const t = window.setTimeout(() => setMatchStinger(null), 3200);
    return () => window.clearTimeout(t);
  }, [matchStinger]);

  useEffect(() => {
    if (!canAuctionCast && canMatchCast && broadcastContext === "auction") {
      setBroadcastContext("match");
      setSelectedEnv("outdoor_daylight");
    }
  }, [canAuctionCast, canMatchCast, broadcastContext]);

  useEffect(() => {
    const conn = (navigator as any).connection;
    if (conn && typeof conn.downlink === "number" && conn.downlink < 5) {
      setNetworkAdvisory(`Detected ${conn.downlink} Mbps uplink (${conn.effectiveType || "cellular"}). Recommend Outdoor Daylight (720p · 2500 kbps) for smooth streaming.`);
    } else {
      setNetworkAdvisory(null);
    }
  }, []);

  useEffect(() => {
    if (canAuctionCast) connect(tournamentId);
  }, [tournamentId, canAuctionCast, connect]);

  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then((devs) => {
        const cams = devs.filter((d) => d.kind === "videoinput");
        setCameras(cams);
        if (cams[0] && !selectedCameraId) setSelectedCameraId(cams[0].deviceId);
      }).catch(() => {});
    }
  }, [selectedCameraId]);

  // Real-time 16:9 Broadcast Canvas Compositor Loop (replaces external OBS!)
  useEffect(() => {
    let raf = 0;
    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          const s = latestStateRef.current;
          const m = latestMatchRef.current;
          const ctxMode = latestCtxRef.current;
          const envId = latestEnvRef.current;
          const mScene = latestStingerRef.current ? "stinger" : (m?.active_overlay || latestMatchSceneRef.current || "score_bug");

          // 1. Background / Live Camera / Screen / Custom Backdrop Layer
          const vid = videoRef.current;
          if ((sourceMode === "camera" || sourceMode === "screen") && vid && vid.readyState >= 2) {
            ctx.drawImage(vid, 0, 0, W, H);
          } else if (sourceMode === "image" && customImage) {
            ctx.drawImage(customImage, 0, 0, W, H);
          } else {
            const grad = ctx.createLinearGradient(0, 0, W, H);
            grad.addColorStop(0, envId === "outdoor_daylight" ? "#0B1220" : "#070B14");
            grad.addColorStop(1, ctxMode === "match" ? "#064E3B" : "#111827");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, W, H);
          }

          if (ctxMode === "match") {
            const sunlight = envId === "outdoor_daylight";
            const inn = (m?.innings || []).find((i: any) => !i.is_completed) || (m?.innings || [])[(m?.innings?.length || 1) - 1];

            if (mScene === "clean_feed") {
              raf = requestAnimationFrame(renderFrame);
              return;
            }

            // Top Channel Bug
            ctx.fillStyle = sunlight ? "rgba(2, 6, 23, 0.96)" : "rgba(7, 11, 20, 0.90)";
            ctx.fillRect(36, 28, 560, 48);
            ctx.fillStyle = "#10B981";
            ctx.fillRect(36, 28, 8, 48);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 19px sans-serif";
            ctx.fillText(`CRICPULSE LIVE · ${m?.match_title || "MATCH BROADCAST"}`, 58, 59);

            // Stinger Banner (Transient on 4 / 6 / Wicket or manual trigger)
            const st = latestStingerRef.current || (mScene === "stinger" ? { title: "BOUNDARY / WICKET STINGER", detail: inn?.last_ball?.commentary_text || "Live Match Action", color: "#F59E0B" } : null);
            if (st) {
              ctx.fillStyle = st.color;
              ctx.fillRect(140, H / 2 - 90, W - 280, 140);
              ctx.fillStyle = "#0F172A";
              ctx.font = "bold 54px sans-serif";
              ctx.textAlign = "center";
              ctx.fillText(st.title, W / 2, H / 2 - 20);
              ctx.font = "bold 20px sans-serif";
              ctx.fillText(String(st.detail).slice(0, 72), W / 2, H / 2 + 22);
              ctx.textAlign = "left";
            }

            // Between-Overs or Innings Scorecard Card (played ONLY on breaks, never covering play)
            if (mScene === "between_overs" || mScene === "scorecard") {
              ctx.fillStyle = "rgba(8, 13, 24, 0.95)";
              ctx.fillRect(100, 150, W - 200, H - 310);
              ctx.strokeStyle = "#10B981";
              ctx.lineWidth = 4;
              ctx.strokeRect(100, 150, W - 200, H - 310);

              ctx.fillStyle = "#34D399";
              ctx.font = "bold 18px sans-serif";
              ctx.fillText(
                mScene === "between_overs" ? "END OF OVER SUMMARY (BETWEEN OVERS)" : "INNINGS SCORECARD BREAK",
                136,
                195
              );
              ctx.fillStyle = "#FFFFFF";
              ctx.font = "bold 36px sans-serif";
              ctx.fillText(
                inn ? `${inn.batting_team?.name || "BATTING"}  ${inn.runs}/${inn.wickets} (${inn.overs} ov)` : "AWAITING PLAY",
                136,
                250
              );
              ctx.fillStyle = "#CBD5E1";
              ctx.font = "bold 22px monospace";
              ctx.fillText(
                `CRR: ${inn?.crr ?? 0}${inn?.target_runs ? `   |   TARGET: ${inn.target_runs}   |   RRR: ${inn.rrr}` : ""}`,
                136,
                300
              );
              if (inn?.striker) {
                ctx.fillStyle = "#FACC15";
                ctx.fillText(`BATSMAN: ${inn.striker.full_name} ${inn.striker.batting.runs}(${inn.striker.batting.balls})*`, 136, 365);
              }
              if (inn?.bowler) {
                ctx.fillStyle = "#38BDF8";
                ctx.fillText(`BOWLER: ${inn.bowler.full_name} ${inn.bowler.bowling.wickets}/${inn.bowler.bowling.runs} (${inn.bowler.bowling.overs})`, 136, 410);
              }
            }

            // Continuous Compact Pitch-Safe Score Bug Strip
            const barY = H - 134;
            ctx.fillStyle = sunlight ? "rgba(2, 6, 23, 0.97)" : "rgba(8, 13, 24, 0.93)";
            ctx.fillRect(36, barY, W - 72, 98);
            ctx.fillStyle = sunlight ? "#FACC15" : "#10B981";
            ctx.fillRect(36, barY, W - 72, 4);

            ctx.fillStyle = "#34D399";
            ctx.font = "bold 22px monospace";
            ctx.fillText(
              inn
                ? `${inn.batting_team?.short_name || "BAT"}  ${inn.runs}/${inn.wickets}  (${inn.overs}/${m?.overs_limit ?? 20} ov) · CRR ${inn.crr ?? 0}${inn.target_runs ? ` · Target ${inn.target_runs}` : ""}`
                : "AWAITING TOSS / LIVE MATCH FEED",
              60,
              barY + 38
            );
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 23px sans-serif";
            const sName = inn?.striker ? `${inn.striker.full_name}* ${inn.striker.batting.runs}(${inn.striker.batting.balls})` : "Strike Open";
            const bName = inn?.bowler ? `Bowl: ${inn.bowler.full_name} ${inn.bowler.bowling.wickets}-${inn.bowler.bowling.runs}` : envId.replace(/_/g, " ").toUpperCase();
            ctx.fillText(`${sName}    |    ${bName}`, 60, barY + 76);

            // This-over 6 ball pills on right
            const ballsArr = (inn?.this_over_balls || []).slice(-6);
            ballsArr.forEach((b: any, idx: number) => {
              const bx = W - 300 + idx * 38;
              const by = barY + 52;
              ctx.beginPath();
              ctx.arc(bx, by, 14, 0, Math.PI * 2);
              ctx.fillStyle = b.is_wicket ? "#E11D48" : (b.runs_off_bat === 4 || b.runs_off_bat === 6) ? "#F59E0B" : "#1E293B";
              ctx.fill();
              ctx.fillStyle = (b.runs_off_bat === 4 || b.runs_off_bat === 6) && !b.is_wicket ? "#0F172A" : "#FFFFFF";
              ctx.font = "bold 13px monospace";
              ctx.textAlign = "center";
              ctx.fillText(b.is_wicket ? "W" : String(b.runs_off_bat + b.extra_runs), bx, by + 5);
              ctx.textAlign = "left";
            });

            raf = requestAnimationFrame(renderFrame);
            return;
          }

          // 2. Top Auction Broadcast Bug
          ctx.fillStyle = "rgba(4, 7, 18, 0.86)";
          ctx.fillRect(36, 28, 430, 52);
          ctx.fillStyle = "#EF4444";
          ctx.fillRect(36, 28, 8, 52);
          ctx.fillStyle = "#FFFFFF";
          ctx.font = "bold 20px sans-serif";
          ctx.fillText(`LIVE · ${s?.tournament_short_name || "MPL 2026"} AUCTION`, 58, 61);

          // Stats Pill Top-Right
          ctx.fillStyle = "rgba(4, 7, 18, 0.86)";
          ctx.fillRect(W - 410, 28, 374, 52);
          ctx.fillStyle = "#FACC15";
          ctx.font = "bold 18px monospace";
          ctx.fillText(
            `SOLD ${s?.stats.sold_count ?? 0}  |  LEFT ${s?.stats.remaining_count ?? 0}`,
            W - 385,
            60
          );

          // 3. Active Overlay Scene Layer (60fps canvas animation for every Auction scene)
          const scene = s?.active_overlay || "live";
          const player = s?.current_player;
          const lr = s?.last_result;
          const now = performance.now();
          const curSceneKey = `${scene}-${player?.id ?? 0}-${lr?.id ?? 0}-${overlayTeamIdRef.current || s?.overlay_team_id || 0}`;
          if (animStateRef.current.sceneKey !== curSceneKey) {
            animStateRef.current.sceneKey = curSceneKey;
            animStateRef.current.sceneAt = now;
          }
          const curBidKey = `${player?.id ?? 0}-${s?.current_bid ?? 0}`;
          if (animStateRef.current.bidKey !== curBidKey) {
            animStateRef.current.bidKey = curBidKey;
            animStateRef.current.bidAt = now;
          }
          const elapsed = Math.max(0, (now - animStateRef.current.sceneAt) / 1000);
          const tEase = Math.min(1, 1 - Math.pow(1 - Math.min(1, elapsed / 0.42), 3));
          const bidPulse = Math.max(0, 1 - (now - animStateRef.current.bidAt) / 700);

          ctx.save();
          if (scene === "sold") {
            const boxH = 380;
            const yOff = (1 - tEase) * 40;
            ctx.globalAlpha = tEase;
            ctx.fillStyle = "rgba(8, 13, 24, 0.94)";
            ctx.fillRect(140, 160 + yOff, W - 280, boxH);
            ctx.strokeStyle = "#F59E0B";
            ctx.lineWidth = 6;
            ctx.strokeRect(140, 160 + yOff, W - 280, boxH);

            ctx.fillStyle = "#FACC15";
            ctx.font = "bold 66px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("SOLD!", W / 2, 255 + yOff);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 44px sans-serif";
            ctx.fillText(lr?.status === "sold" ? (lr.player?.full_name || "PLAYER").toUpperCase() : "AWAITING HAMMER SOLD", W / 2, 340 + yOff);
            ctx.fillStyle = "#38BDF8";
            ctx.font = "bold 30px sans-serif";
            ctx.fillText(
              lr?.status === "sold"
                ? `${lr.winning_team?.name || "FRANCHISE"}  ·  ${formatINR(lr.final_price)}`
                : "Hammer a lot as SOLD in Operator Console to populate final award",
              W / 2,
              420 + yOff
            );
            ctx.textAlign = "left";
          } else if (scene === "unsold") {
            const yOff = (1 - tEase) * 32;
            ctx.globalAlpha = tEase;
            ctx.fillStyle = "rgba(28, 12, 20, 0.94)";
            ctx.fillRect(180, 180 + yOff, W - 360, H - 360);
            ctx.strokeStyle = "#EF4444";
            ctx.lineWidth = 6;
            ctx.strokeRect(180, 180 + yOff, W - 360, H - 360);

            ctx.fillStyle = "#F87171";
            ctx.font = "bold 62px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("UNSOLD · PASSED", W / 2, 300 + yOff);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 38px sans-serif";
            ctx.fillText(
              lr?.status === "unsold" ? (lr.player?.full_name || "PLAYER").toUpperCase() : "NO RECENT UNSOLD LOT",
              W / 2,
              382 + yOff
            );
            ctx.fillStyle = "#CBD5E1";
            ctx.font = "bold 20px monospace";
            ctx.fillText(
              lr?.status === "unsold" ? `RESERVE PRICE: ${formatINR(lr.base_price)}` : "Mark an unbid lot UNSOLD in Operator Console",
              W / 2,
              440 + yOff
            );
            ctx.textAlign = "left";
          } else if (scene === "team") {
            const targetId = overlayTeamIdRef.current ? Number(overlayTeamIdRef.current) : s?.overlay_team_id;
            const team = (s?.teams || []).find((t: any) => t.id === targetId) || s?.teams?.[0];
            const yOff = (1 - tEase) * 28;
            ctx.globalAlpha = tEase;
            ctx.fillStyle = "rgba(11, 17, 29, 0.95)";
            ctx.fillRect(120, 165 + yOff, W - 240, 390);
            ctx.fillStyle = team?.primary_color || "#0EA5E9";
            ctx.fillRect(120, 165 + yOff, W - 240, 8);
            if (team) {
              ctx.fillStyle = "#38BDF8";
              ctx.font = "bold 18px monospace";
              ctx.fillText(`FRANCHISE PURSE SPOTLIGHT · ${team.short_name}`, 165, 220 + yOff);
              ctx.fillStyle = "#FFFFFF";
              ctx.font = "bold 46px sans-serif";
              ctx.fillText(team.name.toUpperCase(), 165, 278 + yOff);

              ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
              ctx.fillRect(165, 315 + yOff, 440, 125);
              ctx.fillStyle = "#34D399";
              ctx.font = "bold 16px sans-serif";
              ctx.fillText("REMAINING PURSE", 190, 350 + yOff);
              ctx.fillStyle = "#FFFFFF";
              ctx.font = "bold 40px monospace";
              ctx.fillText(formatINR(team.remaining_purse), 190, 405 + yOff);

              ctx.fillStyle = "rgba(245, 158, 11, 0.14)";
              ctx.fillRect(635, 315 + yOff, 440, 125);
              ctx.fillStyle = "#FACC15";
              ctx.font = "bold 16px sans-serif";
              ctx.fillText("SQUAD ACQUIRED / SPENT", 660, 350 + yOff);
              ctx.fillStyle = "#FFFFFF";
              ctx.font = "bold 36px monospace";
              ctx.fillText(`${team.players_count} / ${s?.settings.max_squad_size ?? 18} · ${formatINR(team.spent_purse, true)}`, 660, 405 + yOff);
            } else {
              ctx.fillStyle = "#FFFFFF";
              ctx.font = "bold 32px sans-serif";
              ctx.fillText("NO APPROVED TEAMS AVAILABLE", 165, 320 + yOff);
            }
          } else if (scene === "summary") {
            const yOff = (1 - tEase) * 28;
            ctx.globalAlpha = tEase;
            ctx.fillStyle = "rgba(11, 17, 29, 0.95)";
            ctx.fillRect(72, 130 + yOff, W - 144, 460);
            ctx.fillStyle = "#0EA5E9";
            ctx.fillRect(72, 130 + yOff, W - 144, 6);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 32px sans-serif";
            ctx.fillText(`${(s?.tournament_name || "TOURNAMENT").toUpperCase()} · STANDINGS & PURSES`, 108, 188 + yOff);
            ctx.fillStyle = "#FACC15";
            ctx.font = "bold 20px monospace";
            ctx.fillText(
              `SOLD ${s?.stats.sold_count ?? 0}   |   UNSOLD ${s?.stats.unsold_count ?? 0}   |   POOL ${s?.stats.remaining_count ?? 0}   |   SPENT ${formatINR(s?.stats.total_spent ?? 0, true)}`,
              108,
              228 + yOff
            );
            (s?.teams || []).slice(0, 6).forEach((t: any, idx: number) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              const bx = 108 + col * 540;
              const by = 262 + row * 98 + yOff;
              ctx.fillStyle = "rgba(30, 41, 59, 0.72)";
              ctx.fillRect(bx, by, 510, 82);
              ctx.fillStyle = t.primary_color || "#0EA5E9";
              ctx.fillRect(bx, by, 8, 82);
              ctx.fillStyle = "#FFFFFF";
              ctx.font = "bold 22px sans-serif";
              ctx.fillText(`${t.short_name} · ${t.name}`, bx + 24, by + 35);
              ctx.fillStyle = "#34D399";
              ctx.font = "bold 20px monospace";
              ctx.fillText(`${formatINR(t.remaining_purse, true)}  (${t.players_count} pl)`, bx + 24, by + 65);
            });
          } else if (player && scene === "intro") {
            // Walk-On Player Spotlight Animation Card
            const yOff = (1 - tEase) * 34;
            ctx.globalAlpha = tEase;
            ctx.fillStyle = "rgba(11, 17, 29, 0.95)";
            ctx.fillRect(96, 150 + yOff, W - 192, 420);
            ctx.fillStyle = "#0EA5E9";
            ctx.fillRect(96, 150 + yOff, W - 192, 6);

            ctx.fillStyle = "#38BDF8";
            ctx.font = "bold 18px monospace";
            ctx.fillText(
              `NEXT PLAYER SPOTLIGHT  ·  ${player.player_code}  ·  ${player.classification.toUpperCase()}  ·  ${player.primary_role.toUpperCase()}`,
              140,
              205 + yOff
            );

            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 56px sans-serif";
            ctx.fillText(player.full_name.toUpperCase(), 140, 275 + yOff);

            ctx.fillStyle = "#CBD5E1";
            ctx.font = "22px sans-serif";
            ctx.fillText(`${player.batting_style}  ·  ${player.bowling_style}${player.city ? `  ·  ${player.city}` : ""}`, 140, 316 + yOff);

            const statsList = [
              ["MATCHES", String(player.stats_json?.matches ?? 0)],
              ["RUNS", String(player.stats_json?.runs ?? 0)],
              ["WICKETS", String(player.stats_json?.wickets ?? 0)],
              ["SR", String(player.stats_json?.strike_rate ?? 0)],
            ];
            statsList.forEach(([k, v], idx) => {
              const sx = 140 + idx * 175;
              const sy = 355 + yOff;
              ctx.fillStyle = "rgba(30, 41, 59, 0.85)";
              ctx.fillRect(sx, sy, 155, 86);
              ctx.fillStyle = "#94A3B8";
              ctx.font = "bold 14px sans-serif";
              ctx.fillText(k, sx + 16, sy + 28);
              ctx.fillStyle = "#FFFFFF";
              ctx.font = "bold 30px monospace";
              ctx.fillText(v, sx + 16, sy + 68);
            });

            // Base Reserve Price Card
            ctx.fillStyle = "rgba(245, 158, 11, 0.18)";
            ctx.fillRect(W - 420, 345 + yOff, 280, 96);
            ctx.fillStyle = "#FACC15";
            ctx.font = "bold 16px sans-serif";
            ctx.fillText("BASE RESERVE PRICE", W - 396, 376 + yOff);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 34px monospace";
            ctx.fillText(formatINR(player.base_price), W - 396, 422 + yOff);

            // Walk-on progress bar (4.5s intro window)
            const introProg = Math.min(1, elapsed / 4.5);
            ctx.fillStyle = "#94A3B8";
            ctx.font = "15px sans-serif";
            ctx.fillText("INTRODUCING PLAYER · BIDDING OPENS SHORTLY", 140, 495 + yOff);
            ctx.fillStyle = "rgba(148, 163, 184, 0.25)";
            ctx.fillRect(140, 514 + yOff, W - 280, 8);
            ctx.fillStyle = "#0EA5E9";
            ctx.fillRect(140, 514 + yOff, (W - 280) * introProg, 8);
          } else if (player) {
            // Lower-Third Live Bidding Bar with Bid Flash Pulse
            const barY = H - 175 + (1 - tEase) * 24;
            ctx.fillStyle = "rgba(8, 13, 24, 0.94)";
            ctx.fillRect(36, barY, W - 72, 132);
            ctx.fillStyle = bidPulse > 0 ? "#FACC15" : "#00D4FF";
            ctx.fillRect(36, barY, W - 72, 4);

            ctx.fillStyle = "#38BDF8";
            ctx.font = "bold 18px monospace";
            ctx.fillText(`${player.player_code} · ${player.primary_role.toUpperCase()} · ${player.classification.toUpperCase()}`, 64, barY + 40);

            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 42px sans-serif";
            ctx.fillText(player.full_name.toUpperCase(), 64, barY + 92);

            ctx.fillStyle = `rgba(245, 158, 11, ${0.16 + bidPulse * 0.24})`;
            ctx.fillRect(W - 560, barY + 16, 360, 100);
            ctx.fillStyle = "#FACC15";
            ctx.font = "bold 16px sans-serif";
            ctx.fillText(s?.current_bid ? "CURRENT BID" : "BASE PRICE", W - 538, barY + 44);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 36px monospace";
            ctx.fillText(formatINR(s?.current_bid ?? player.base_price), W - 538, barY + 86);

            if (s?.current_bidder_team) {
              ctx.fillStyle = "#38BDF8";
              ctx.font = "bold 18px sans-serif";
              ctx.fillText(s.current_bidder_team.name, W - 538, barY + 110);
            }

            ctx.beginPath();
            ctx.arc(W - 115, barY + 66, 44, 0, Math.PI * 2);
            ctx.strokeStyle = (s?.countdown_remaining ?? 0) <= 5 ? "#FACC15" : "#00D4FF";
            ctx.lineWidth = 6;
            ctx.stroke();
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 30px monospace";
            ctx.textAlign = "center";
            ctx.fillText(String(s?.countdown_remaining ?? 0), W - 115, barY + 76);
            ctx.textAlign = "left";
          } else {
            ctx.fillStyle = "rgba(8, 13, 24, 0.9)";
            ctx.fillRect(240, H / 2 - 70, W - 480, 140);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 34px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("AUCTION FLOOR READY · SELECT NEXT PLAYER", W / 2, H / 2 + 10);
            ctx.textAlign = "left";
          }
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(renderFrame);
    };
    raf = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(raf);
  }, [sourceMode, customImage]);

  const stopMediaTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const attachMediaToVideo = async (media: MediaStream) => {
    streamRef.current = media;
    const vid = videoRef.current;
    if (vid) {
      vid.srcObject = media;
      vid.muted = true;
      await vid.play();
    }
    setCaptureWarning(null);
  };

  const connectCamera = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg =
        "Camera API requires HTTPS (e.g. Oracle Cloud + Caddy) or http://localhost. Plain http:// LAN IPs are blocked by browser security.";
      setCaptureWarning(msg);
      push({ title: "Secure Origin Required", description: msg, variant: "error" });
      return;
    }
    try {
      stopMediaTracks();
      let media: MediaStream;
      try {
        media = await navigator.mediaDevices.getUserMedia({
          video: selectedCameraId ? { deviceId: { ideal: selectedCameraId }, width: { ideal: 1280 }, height: { ideal: 720 } } : true,
          audio: true,
        });
      } catch {
        // Fallback without audio or strict constraints (e.g. camera without mic or mobile Safari)
        media = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      await attachMediaToVideo(media);
      setSourceMode("camera");
      // Refresh device labels after permission grant
      const devs = await navigator.mediaDevices.enumerateDevices();
      setCameras(devs.filter((d) => d.kind === "videoinput"));
      push({ title: "Camera Connected", description: "Live feed active in Broadcast Monitor", variant: "success" });
    } catch (err: any) {
      const msg = err?.message || "Camera permission denied or no camera detected.";
      setCaptureWarning(msg);
      push({ title: "Camera Access Failed", description: msg, variant: "error" });
    }
  };

  const connectScreenShare = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      const msg =
        "Screen Sharing requires a desktop browser on HTTPS or http://localhost (mobile browsers do not support getDisplayMedia).";
      setCaptureWarning(msg);
      push({ title: "Screen Share Unavailable", description: msg, variant: "error" });
      return;
    }
    try {
      stopMediaTracks();
      const media = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      await attachMediaToVideo(media);
      setSourceMode("screen");
      push({ title: "Screen Feed Active", variant: "success" });
    } catch (err: any) {
      push({ title: "Screen Share Cancelled", description: err?.message || "Cancelled", variant: "info" });
    }
  };

  const handleBackdropUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      stopMediaTracks();
      setCustomImage(img);
      setSourceMode("image");
      push({ title: "Custom Studio Backdrop Loaded", variant: "success" });
    };
    img.src = URL.createObjectURL(file);
  };

  const createMixedStream = (): MediaStream => {
    const canvas = canvasRef.current!;
    const canvasStream = canvas.captureStream(30);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((at) => canvasStream.addTrack(at));
    }
    return canvasStream;
  };

  const createSafeRecorder = (stream: MediaStream): MediaRecorder => {
    const candidates = [
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp8",
      "video/webm",
      "video/mp4",
    ];
    for (const mime of candidates) {
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(mime)) {
        try {
          return new MediaRecorder(stream, { mimeType: mime });
        } catch {
          // try next codec
        }
      }
    }
    return new MediaRecorder(stream);
  };

  const toggleRecording = () => {
    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    try {
      recordedChunksRef.current = [];
      const stream = createMixedStream();
      const rec = createSafeRecorder(stream);
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: rec.mimeType || "video/webm" });
        setRecordedUrl(URL.createObjectURL(blob));
        push({ title: "Broadcast Recording Ready", description: "Click Download Video below.", variant: "success" });
      };
      rec.start(1000);
      recorderRef.current = rec;
      setIsRecording(true);
      push({ title: "Recording Started", variant: "info" });
    } catch (err: any) {
      push({ title: "Recording Error", description: err.message, variant: "error" });
    }
  };

  const toggleLiveStream = () => {
    if (isStreaming) {
      recorderRef.current?.stop();
      rtmpWsRef.current?.send("stop");
      rtmpWsRef.current?.close();
      setIsStreaming(false);
      setStreamStatusMsg("Stream ended");
      return;
    }
    if (!streamKey.trim()) {
      push({ title: "Stream Key Required", description: "Paste your YouTube / Instagram stream key first.", variant: "error" });
      return;
    }
    const targetUrl = `${rtmpBase.trim()}${streamKey.trim()}`;
    const token = getAuthToken();
    const wsPath = token ? `/ws/broadcast/stream?token=${encodeURIComponent(token)}` : "/ws/broadcast/stream";
    const ws = new WebSocket(getWsUrl(wsPath));
    rtmpWsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ rtmp_url: targetUrl, context: broadcastContext, environment: selectedEnv }));
    };

    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      setStreamStatusMsg(msg.message);
      if (msg.status === "live") {
        const stream = createMixedStream();
        const rec = new MediaRecorder(stream, { mimeType: "video/webm" });
        rec.ondataavailable = async (e) => {
          if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) {
            ws.send(await e.data.arrayBuffer());
          }
        };
        rec.start(500);
        recorderRef.current = rec;
        setIsStreaming(true);
        push({ title: "LIVE STREAM STARTED", description: `Broadcasting to ${platform.toUpperCase()}`, variant: "gold" });
      } else if (msg.status === "error") {
        push({ title: "Stream Relay Notice", description: msg.message, variant: "error" });
        setIsStreaming(false);
      }
    };
  };

  const setScene = async (scene: string) => {
    try {
      const updated = await apiFetch<any>(`/auction/${tournamentId}/overlay`, {
        method: "POST",
        body: JSON.stringify({
          active_overlay: scene,
          overlay_team_id: overlayTeamId ? Number(overlayTeamId) : null,
        }),
      });
      if (updated && typeof updated === "object" && "session_id" in updated) {
        useAuctionStore.setState({ state: updated, lastSeq: updated.seq ?? 0, isStale: false });
      }
      push({ title: `Auction Scene: ${scene.toUpperCase()}`, variant: "info" });
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const setMatchScene = async (scene: "score_bug" | "between_overs" | "scorecard" | "stinger" | "clean_feed") => {
    setMatchOverlayMode(scene);
    if (!activeMatch?.id) return;
    try {
      await apiFetch(`/matches/${activeMatch.id}/overlay`, {
        method: "POST",
        body: JSON.stringify({ active_overlay: scene }),
      });
      push({ title: `Match Scene: ${scene.replace(/_/g, " ").toUpperCase()}`, variant: "success" });
    } catch (err: any) {
      push({ title: "Overlay Sync Notice", description: err.message, variant: "info" });
    }
  };

  const baseUrl = window.location.origin;
  const auctionOverlays = [
    { key: "intro", title: "Player Intro", path: `/overlay/${tournamentId}/intro` },
    { key: "live", title: "Live Bidding", path: `/overlay/${tournamentId}/live` },
    { key: "sold", title: "SOLD Celebration", path: `/overlay/${tournamentId}/sold` },
    { key: "unsold", title: "UNSOLD Stamp", path: `/overlay/${tournamentId}/unsold` },
    { key: "team", title: "Team Purse", path: overlayTeamId ? `/overlay/${tournamentId}/team/${overlayTeamId}` : `/overlay/${tournamentId}/team` },
    { key: "summary", title: "Summary Bar", path: `/overlay/${tournamentId}/summary` },
  ];

  const mId = activeMatch?.id || 1;
  const matchOverlays = [
    { key: "score_bug" as const, title: "Score Bug (Play)", path: `/overlay/match/${mId}/live` },
    { key: "between_overs" as const, title: "Between Overs", path: `/overlay/match/${mId}/between-overs` },
    { key: "scorecard" as const, title: "Innings Scorecard", path: `/overlay/match/${mId}/scorecard` },
    { key: "stinger" as const, title: "4 / 6 / Wicket Stinger", path: `/overlay/match/${mId}` },
    { key: "clean_feed" as const, title: "Clean Feed", path: `/overlay/match/${mId}` },
  ];

  const overlays = broadcastContext === "match" ? matchOverlays : auctionOverlays;
  const sceneGuide = capabilities?.context_profiles?.[broadcastContext]?.overlay_scenes || [];

  const selectedPreset = (capabilities?.presets || []).find((p: any) => p.id === platform);

  return (
    <div className="w-full space-y-6">
      {/* Offscreen rendered (never display:none so Safari/Chrome always decode live video frames to canvas) */}
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0"
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-3xl font-bold uppercase tracking-wider text-theme-primary">
            <Radio className="h-7 w-7 text-rose-500" /> Built-In Broadcast &amp; Streaming Studio
          </h1>
          <p className="text-xs text-theme-muted">
            Zero-OBS live camera compositor, automated IPL overlays, local recording &amp; direct YouTube / Instagram / RTMP streaming
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <StatusPill status={isStreaming ? "live" : isRecording ? "on_auction" : "idle"} />
          <Select className="w-full sm:w-60" value={tournamentId} onChange={(e) => setTournamentId(Number(e.target.value))}>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </div>
      </div>

      {/* Adaptive Broadcast Context & Environment Bar */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-theme-muted mr-1">Broadcast Context:</span>
            <Button
              size="sm"
              variant={broadcastContext === "auction" ? "primary" : "outline"}
              disabled={!canAuctionCast}
              onClick={() => {
                setBroadcastContext("auction");
                setSelectedEnv("indoor_studio");
              }}
            >
              Auction Studio {!canAuctionCast && "(Not Purchased)"}
            </Button>
            <Button
              size="sm"
              variant={broadcastContext === "match" ? "success" : "outline"}
              disabled={!canMatchCast}
              onClick={() => {
                setBroadcastContext("match");
                setSelectedEnv("outdoor_daylight");
              }}
            >
              Match Ground OB {!canMatchCast && "(Not Purchased)"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <span className="text-xs font-semibold text-theme-muted">Environment:</span>
            <Select
              className="w-full sm:w-64 h-9 text-xs"
              value={selectedEnv}
              onChange={(e) => setSelectedEnv(e.target.value)}
            >
              {(capabilities?.context_profiles?.[broadcastContext]?.environments || []).map((env: any) => (
                <option key={env.id} value={env.id}>
                  {env.label} ({env.resolution} · {env.bitrate_kbps} kbps)
                </option>
              ))}
            </Select>
            {broadcastContext === "match" && tournamentMatches.length > 0 && (
              <Select
                className="w-full sm:w-52 h-9 text-xs"
                value={activeMatch?.id || 0}
                onChange={(e) => setSelectedMatchId(Number(e.target.value))}
              >
                {tournamentMatches.map((m: any) => (
                  <option key={m.id} value={m.id}>{m.match_title}</option>
                ))}
              </Select>
            )}
          </div>
        </div>
        {(networkAdvisory || capabilities?.context_profiles?.[broadcastContext]?.environments?.find((e: any) => e.id === selectedEnv)) && (
          <div className="surface-inset rounded-lg px-3 py-2 text-xs text-theme-secondary flex flex-wrap justify-between gap-2">
            <span>
              <strong>Profile:</strong>{" "}
              {capabilities?.context_profiles?.[broadcastContext]?.environments?.find((e: any) => e.id === selectedEnv)?.audio_profile} —{" "}
              {capabilities?.context_profiles?.[broadcastContext]?.environments?.find((e: any) => e.id === selectedEnv)?.notes}
            </span>
            {networkAdvisory && <span className="text-amber-400 font-semibold">{networkAdvisory}</span>}
          </div>
        )}
      </Card>

      {/* Main Studio Monitor + Controls */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Program Output Monitor (16:9 Canvas) */}
        <Card glow className="lg:col-span-8 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-widest text-sky-500">
              16:9 Program Output Monitor (1280×720 HD)
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={sourceMode === "backdrop" ? "primary" : "outline"} onClick={() => { stopMediaTracks(); setSourceMode("backdrop"); }}>
                Studio Backdrop
              </Button>
              <Button size="sm" variant={sourceMode === "camera" ? "primary" : "outline"} onClick={connectCamera}>
                <Camera className="h-3.5 w-3.5" /> Connect Camera
              </Button>
              <Button size="sm" variant={sourceMode === "screen" ? "primary" : "outline"} onClick={connectScreenShare}>
                <Monitor className="h-3.5 w-3.5" /> Share Screen
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs font-medium text-theme-primary hover:border-sky-500">
                Upload Backdrop
                <input type="file" accept="image/*" className="hidden" onChange={handleBackdropUpload} />
              </label>
            </div>
          </div>

          {captureWarning && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-600 dark:text-amber-200">
              {captureWarning}
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-[var(--border-color)] bg-black">
            <canvas ref={canvasRef} width={1280} height={720} className="w-full aspect-video block" />
          </div>

          {/* Scene Switcher Bar (Cleanly Grouped & Optimal) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {broadcastContext === "match"
                  ? matchOverlays.map((o) => {
                      const active = (activeMatch?.active_overlay || matchOverlayMode) === o.key;
                      return (
                        <Button
                          key={o.key}
                          size="sm"
                          variant={active ? "success" : "outline"}
                          onClick={() => setMatchScene(o.key)}
                        >
                          {o.title}
                        </Button>
                      );
                    })
                  : auctionOverlays.map((o) => (
                      <Button
                        key={o.key}
                        size="sm"
                        variant={state?.active_overlay === o.key ? "gold" : "outline"}
                        onClick={() => setScene(o.key)}
                      >
                        {o.title}
                      </Button>
                    ))}
              </div>

              {broadcastContext === "auction" && state?.teams && state.teams.length > 0 && (
                <Select
                  className="w-full sm:w-44 h-8 text-xs"
                  value={overlayTeamId}
                  onChange={(e) => setOverlayTeamId(e.target.value ? Number(e.target.value) : "")}
                  title="Select Franchise for Team Purse Scene"
                >
                  <option value="">Team Spotlight: Auto</option>
                  {state.teams.map((t) => (
                    <option key={t.id} value={t.id}>{t.short_name} · {t.name}</option>
                  ))}
                </Select>
              )}

              <div className="flex items-center gap-2">
                <Button size="sm" variant={isRecording ? "danger" : "purple"} onClick={toggleRecording}>
                  {isRecording ? <Square className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                  {isRecording ? "Stop Recording" : "Record Locally"}
                </Button>
                {recordedUrl && (
                  <a href={recordedUrl} download={`CricPulse_Broadcast_${broadcastContext}_${Date.now()}.webm`}>
                    <Button size="sm" variant="success">
                      <Download className="h-3.5 w-3.5" /> Download Video
                    </Button>
                  </a>
                )}
              </div>
            </div>
          </div>

          {sceneGuide.length > 0 && (
            <div className="surface-inset rounded-xl p-3 space-y-2">
              <div className="text-xs font-semibold text-theme-primary">
                Overlay Scheduling Guide ({broadcastContext === "match" ? "Match Play vs Break Rules" : "Auction Stage Rules"})
              </div>
              <div className="grid sm:grid-cols-2 gap-2 text-xs">
                {sceneGuide.map((sc: any) => (
                  <div key={sc.id} className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2">
                    <div className="font-semibold text-sky-600 dark:text-sky-400">{sc.label}</div>
                    <div className="text-theme-muted">{sc.when}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* Right Panel: Go Live (YouTube / Instagram / RTMP) + Camera Recommendations */}
        <div className="lg:col-span-4 space-y-5">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
                <Youtube className="h-5 w-5 text-rose-500" /> Go Live (YouTube / IG / RTMP)
              </h2>
              <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${capabilities?.rtmp_relay_available ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"}`}>
                {capabilities?.rtmp_relay_available ? "FFmpeg Ready" : "FFmpeg Optional"}
              </span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-theme-muted">Camera Device</label>
                <Select value={selectedCameraId} onChange={(e) => setSelectedCameraId(e.target.value)}>
                  {cameras.length === 0 ? (
                    <option value="">Default Webcam / Capture Card</option>
                  ) : (
                    cameras.map((c, idx) => (
                      <option key={c.deviceId || idx} value={c.deviceId}>
                        {c.label || `Camera ${idx + 1}`}
                      </option>
                    ))
                  )}
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-theme-muted">Streaming Platform</label>
                <Select
                  value={platform}
                  onChange={(e) => {
                    const p = e.target.value;
                    setPlatform(p);
                    const found = (capabilities?.presets || []).find((x: any) => x.id === p);
                    if (found) setRtmpBase(found.rtmp_base);
                  }}
                >
                  <option value="youtube">YouTube Live</option>
                  <option value="instagram">Instagram Live Producer</option>
                  <option value="facebook">Facebook Live</option>
                  <option value="custom">Custom RTMP Server</option>
                </Select>
              </div>

              {selectedPreset && (
                <div className="surface-inset rounded-lg p-3 text-[11px] space-y-1 text-theme-secondary">
                  <div><strong>Resolution:</strong> {selectedPreset.recommended_resolution} · {selectedPreset.recommended_fps}fps</div>
                  <div><strong>Bitrate:</strong> {selectedPreset.recommended_bitrate_kbps} kbps</div>
                  <div className="text-theme-muted">{selectedPreset.notes}</div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs text-theme-muted">RTMP Server URL</label>
                <Input value={rtmpBase} onChange={(e) => setRtmpBase(e.target.value)} />
              </div>

              <div>
                <label className="mb-1 block text-xs text-theme-muted">Stream Key</label>
                <Input
                  type="password"
                  placeholder="Paste secret stream key from YouTube/IG"
                  value={streamKey}
                  onChange={(e) => setStreamKey(e.target.value)}
                />
              </div>

              <Button
                variant={isStreaming ? "danger" : "gold"}
                size="lg"
                className="w-full"
                onClick={toggleLiveStream}
              >
                {isStreaming ? "STOP LIVE STREAM" : "GO LIVE NOW"}
              </Button>
              {streamStatusMsg && (
                <div className="text-xs text-center text-theme-muted">{streamStatusMsg}</div>
              )}
            </div>
          </Card>

          {/* Smart Camera & Auctioneer Recommendations */}
          <Card className="p-5 space-y-3">
            <h3 className="flex items-center gap-2 font-display text-lg font-bold uppercase text-theme-primary">
              <Lightbulb className="h-5 w-5 text-amber-500" /> Smart Studio Recommendations
            </h3>
            <ul className="space-y-2 text-xs text-theme-secondary">
              {(capabilities?.camera_recommendations || []).map((rec: string) => (
                <li key={rec} className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>{rec}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {/* Collapsible Optional External OBS Fallback */}
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-theme-primary">
            <Tv className="h-4 w-4 text-purple-500" /> Advanced: Optional External OBS Browser Source URLs
          </div>
          <Button size="sm" variant="outline" onClick={() => setShowObsFallback((v) => !v)}>
            {showObsFallback ? "Hide OBS URLs" : "Show OBS URLs"}
          </Button>
        </div>

        {showObsFallback && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {broadcastContext === "auction" && (
              <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-3">
                <span className="text-xs text-theme-muted">Team Overlay Target:</span>
                <Select className="w-full sm:w-56 h-9 text-xs" value={overlayTeamId} onChange={(e) => setOverlayTeamId(e.target.value ? Number(e.target.value) : "")}>
                  <option value="">Auto / First Team</option>
                  {(state?.teams || []).map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </Select>
              </div>
            )}
            {overlays.map((o) => (
              <div key={o.key} className="surface-inset rounded-xl p-3 space-y-2">
                <div className="font-display text-sm font-bold text-theme-primary">{o.title}</div>
                <div className="font-mono text-[11px] text-sky-500 break-all">{baseUrl}{o.path}</div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      navigator.clipboard.writeText(`${baseUrl}${o.path}`);
                      push({ title: "Copied OBS URL", variant: "success" });
                    }}
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </Button>
                  <a href={o.path} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="ghost"><ExternalLink className="h-3 w-3" /></Button>
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
