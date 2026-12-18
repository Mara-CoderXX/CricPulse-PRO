import { useEffect, useRef, useState } from "react";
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
import { apiFetch } from "@/lib/api";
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
  const [platform, setPlatform] = useState("youtube");
  const [rtmpBase, setRtmpBase] = useState("rtmp://a.rtmp.youtube.com/live2/");
  const [streamKey, setStreamKey] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatusMsg, setStreamStatusMsg] = useState<string | null>(null);
  const [showObsFallback, setShowObsFallback] = useState(false);

  const { data: tournaments = [] } = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => apiFetch<Tournament[]>("/tournaments"),
  });

  const { data: capabilities } = useQuery({
    queryKey: ["broadcast-capabilities"],
    queryFn: () => apiFetch<any>("/broadcast/capabilities"),
  });

  useEffect(() => {
    connect(tournamentId);
  }, [tournamentId, connect]);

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

          // 1. Background / Live Camera / Screen / Custom Backdrop Layer
          const vid = videoRef.current;
          if ((sourceMode === "camera" || sourceMode === "screen") && vid && vid.readyState >= 2) {
            ctx.drawImage(vid, 0, 0, W, H);
          } else if (sourceMode === "image" && customImage) {
            ctx.drawImage(customImage, 0, 0, W, H);
          } else {
            const grad = ctx.createLinearGradient(0, 0, W, H);
            grad.addColorStop(0, "#040712");
            grad.addColorStop(0.5, "#0F172A");
            grad.addColorStop(1, "#1E1B4B");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, W, H);

            // Subtle stadium floodlight arcs
            ctx.fillStyle = "rgba(0, 212, 255, 0.10)";
            ctx.beginPath();
            ctx.arc(W * 0.18, H * 0.1, 260, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "rgba(124, 58, 237, 0.12)";
            ctx.beginPath();
            ctx.arc(W * 0.85, H * 0.15, 280, 0, Math.PI * 2);
            ctx.fill();
          }

          // 2. Top Broadcast Bug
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

          // 3. Active Overlay Scene Layer
          const scene = s?.active_overlay || "live";
          const player = s?.current_player;
          const lr = s?.last_result;

          if (scene === "sold" && lr?.status === "sold") {
            ctx.fillStyle = "rgba(6, 12, 30, 0.92)";
            ctx.fillRect(140, 150, W - 280, H - 300);
            ctx.strokeStyle = "#FACC15";
            ctx.lineWidth = 6;
            ctx.strokeRect(140, 150, W - 280, H - 300);

            ctx.fillStyle = "#FACC15";
            ctx.font = "bold 68px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("SOLD!", W / 2, 260);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 46px sans-serif";
            ctx.fillText(lr.player?.full_name || "PLAYER", W / 2, 345);
            ctx.fillStyle = "#38BDF8";
            ctx.font = "bold 32px sans-serif";
            ctx.fillText(
              `${lr.winning_team?.name || ""}  ·  ${formatINR(lr.final_price)}`,
              W / 2,
              420
            );
            ctx.textAlign = "left";
          } else if (scene === "unsold" && lr?.status === "unsold") {
            ctx.fillStyle = "rgba(30, 10, 20, 0.92)";
            ctx.fillRect(180, 180, W - 360, H - 360);
            ctx.strokeStyle = "#EF4444";
            ctx.lineWidth = 6;
            ctx.strokeRect(180, 180, W - 360, H - 360);

            ctx.fillStyle = "#F87171";
            ctx.font = "bold 64px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("UNSOLD · PASSED", W / 2, 300);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 40px sans-serif";
            ctx.fillText(lr.player?.full_name || "PLAYER", W / 2, 385);
            ctx.textAlign = "left";
          } else if (player) {
            // Lower-Third IPL Auction Bar
            const barY = H - 175;
            ctx.fillStyle = "rgba(4, 7, 18, 0.92)";
            ctx.fillRect(36, barY, W - 72, 132);
            ctx.fillStyle = "#00D4FF";
            ctx.fillRect(36, barY, W - 72, 4);

            ctx.fillStyle = "#38BDF8";
            ctx.font = "bold 18px monospace";
            ctx.fillText(`${player.player_code} · ${player.primary_role.toUpperCase()} · ${player.classification.toUpperCase()}`, 64, barY + 40);

            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 42px sans-serif";
            ctx.fillText(player.full_name.toUpperCase(), 64, barY + 92);

            // Current Bid Box
            ctx.fillStyle = "rgba(245, 158, 11, 0.16)";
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

            // Countdown Circle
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
          }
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
    const ws = new WebSocket(getWsUrl("/ws/broadcast/stream"));
    rtmpWsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ rtmp_url: targetUrl }));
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
      await apiFetch(`/auction/${tournamentId}/overlay`, {
        method: "POST",
        body: JSON.stringify({
          active_overlay: scene,
          overlay_team_id: overlayTeamId ? Number(overlayTeamId) : null,
        }),
      });
      push({ title: `Broadcast Scene: ${scene.toUpperCase()}`, variant: "info" });
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const baseUrl = window.location.origin;
  const overlays = [
    { key: "intro", title: "Player Intro", path: `/overlay/${tournamentId}/intro` },
    { key: "live", title: "Live Bidding", path: `/overlay/${tournamentId}/live` },
    { key: "sold", title: "SOLD Celebration", path: `/overlay/${tournamentId}/sold` },
    { key: "unsold", title: "UNSOLD Stamp", path: `/overlay/${tournamentId}/unsold` },
    { key: "team", title: "Team Purse", path: overlayTeamId ? `/overlay/${tournamentId}/team/${overlayTeamId}` : `/overlay/${tournamentId}/team` },
    { key: "summary", title: "Summary Bar", path: `/overlay/${tournamentId}/summary` },
  ];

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

        <div className="flex items-center gap-3">
          <StatusPill status={isStreaming ? "live" : isRecording ? "on_auction" : "idle"} />
          <Select className="w-60" value={tournamentId} onChange={(e) => setTournamentId(Number(e.target.value))}>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </div>
      </div>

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

          {/* Scene Switcher Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {overlays.map((o) => (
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

            <div className="flex items-center gap-2">
              <Button size="sm" variant={isRecording ? "danger" : "purple"} onClick={toggleRecording}>
                {isRecording ? <Square className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                {isRecording ? "Stop Recording" : "Record Locally"}
              </Button>
              {recordedUrl && (
                <a href={recordedUrl} download={`Satuu_Bidder_Pro_Broadcast_${Date.now()}.webm`}>
                  <Button size="sm" variant="success">
                    <Download className="h-3.5 w-3.5" /> Download Video
                  </Button>
                </a>
              )}
            </div>
          </div>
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
            <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-3">
              <span className="text-xs text-theme-muted">Team Overlay Target:</span>
              <Select className="w-56 h-8 text-xs" value={overlayTeamId} onChange={(e) => setOverlayTeamId(e.target.value ? Number(e.target.value) : "")}>
                <option value="">Auto / First Team</option>
                {(state?.teams || []).map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </Select>
            </div>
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
