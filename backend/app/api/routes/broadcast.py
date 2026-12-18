import asyncio
import ipaddress
import json
import logging
import shutil
import socket
import time
from typing import Optional
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.api.deps import authenticate_websocket, get_current_user_optional, get_user_permissions
from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.core.logging_config import sanitize_log_data
from app.models.auth import User
from app.services.entitlements import evaluate_organisation_entitlements, resolve_user_organisation

router = APIRouter(tags=["Broadcast Studio"])
settings = get_settings()
logger = logging.getLogger("cricpulse.broadcast")

_active_broadcast_processes = 0
_broadcast_lock = asyncio.Lock()


def get_active_broadcast_count() -> int:
    return _active_broadcast_processes


def validate_rtmp_destination(rtmp_url: str) -> str:
    cleaned = (rtmp_url or "").strip()
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in {"rtmp", "rtmps"}:
        raise ValueError("Only rtmp:// or rtmps:// destinations are permitted")
    hostname = parsed.hostname
    if not hostname:
        raise ValueError("Destination URL must include a valid hostname")
    if parsed.port is not None and (parsed.port < 1 or parsed.port > 65535):
        raise ValueError("Invalid destination port")

    if not settings.ALLOW_PRIVATE_RTMP_TARGETS:
        try:
            addr_infos = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "rtmps" else 1935), type=socket.SOCK_STREAM)
        except socket.gaierror:
            raise ValueError("Unable to resolve RTMP destination hostname")
        if not addr_infos:
            raise ValueError("Destination hostname resolved to no addresses")
        for info in addr_infos:
            ip_str = info[4][0]
            ip_obj = ipaddress.ip_address(ip_str)
            if (
                ip_obj.is_private
                or ip_obj.is_loopback
                or ip_obj.is_link_local
                or ip_obj.is_multicast
                or ip_obj.is_reserved
                or ip_obj.is_unspecified
            ):
                raise ValueError("Private, loopback, or internal network RTMP destinations are blocked")
    return cleaned


STREAM_PRESETS = [
    {
        "id": "youtube",
        "name": "YouTube Live",
        "rtmp_base": "rtmp://a.rtmp.youtube.com/live2/",
        "recommended_resolution": "1920x1080 (16:9)",
        "recommended_fps": 30,
        "recommended_bitrate_kbps": 4500,
        "notes": "Open YouTube Studio -> Go Live -> Copy Stream Key and paste below.",
    },
    {
        "id": "instagram",
        "name": "Instagram Live Producer",
        "rtmp_base": "rtmps://live-upload.instagram.com:443/rtmp/",
        "recommended_resolution": "1080x1920 (9:16 Vertical) or 16:9 Safe Crop",
        "recommended_fps": 30,
        "recommended_bitrate_kbps": 3500,
        "notes": "Enable Instagram Live Producer on desktop to obtain your Stream URL & Stream Key.",
    },
    {
        "id": "facebook",
        "name": "Facebook Live",
        "rtmp_base": "rtmps://live-api-s.facebook.com:443/rtmp/",
        "recommended_resolution": "1920x1080 (16:9)",
        "recommended_fps": 30,
        "recommended_bitrate_kbps": 4000,
        "notes": "Open Facebook Live Producer -> Use Stream Key.",
    },
    {
        "id": "custom",
        "name": "Custom RTMP / Restream",
        "rtmp_base": "rtmp://",
        "recommended_resolution": "1920x1080",
        "recommended_fps": 30,
        "recommended_bitrate_kbps": 4500,
        "notes": "Compatible with Restream, Twitch, or any custom RTMP ingest server.",
    },
]


BROADCAST_CONTEXT_PROFILES = {
    "auction": {
        "id": "auction",
        "title": "Auction Studio Broadcast",
        "description": "Indoor stage & auction hall setup with player spotlight, bid pulse ticker, team purse ribbon, and Sold/Unsold celebrations.",
        "required_source_feature": "auction_engine",
        "graphics_modules": [
            "player_spotlight",
            "bid_pulse_ticker",
            "team_purse_ribbon",
            "sold_unsold_celebration",
            "category_queue_strip",
        ],
        "overlay_scenes": [
            {"id": "intro", "label": "Player Spotlight", "when": "Show before first bid when a lot walks onto the stage"},
            {"id": "live", "label": "Live Bidding Lower-Third", "when": "Active continuously during open bidding; hides non-bid chatter"},
            {"id": "sold", "label": "Sold Gavel Stinger", "when": "Plays 4s celebration banner immediately upon Sold confirmation"},
            {"id": "unsold", "label": "Unsold Stamp", "when": "Plays 3s neutral pass graphic when hammer passes"},
            {"id": "team", "label": "Franchise Purse Strip", "when": "Show between sets or during auction timeouts"},
            {"id": "summary", "label": "Tournament Pool Bar", "when": "Show during long breaks with Sold/Remaining ticker"},
        ],
        "environments": [
            {
                "id": "indoor_studio",
                "label": "Indoor Auction Hall / Stage",
                "resolution": "1920x1080",
                "fps": 30,
                "bitrate_kbps": 4500,
                "audio_profile": "Stage Lapel / Podium Condenser (-14 LUFS, low background gate)",
                "contrast_theme": "studio_dark",
                "notes": "Framing leaves lower 22% open for IPL-style bid lower-third and team purse bar.",
            },
            {
                "id": "offline_lan_projector",
                "label": "Offline LAN Venue & Projector",
                "resolution": "1920x1080",
                "fps": 30,
                "bitrate_kbps": 6000,
                "audio_profile": "Hall PA Output",
                "contrast_theme": "studio_dark",
                "notes": "Zero internet dependency; drives venue projector + local WebM capture cleanly.",
            },
        ],
    },
    "match": {
        "id": "match",
        "title": "Live Match Pitch / Ground Broadcast",
        "description": "Outdoor cricket ground OB setup with sunlight-readable score bug, batsman/bowler strips, current-over balls, and 4/6/Wicket stingers.",
        "required_source_feature": "live_scoring",
        "graphics_modules": [
            "match_score_bug",
            "batsman_bowler_strip",
            "current_over_bubbles",
            "boundary_wicket_stingers",
            "between_overs_summary",
            "innings_scorecard",
            "commentary_ticker",
            "points_table_panel",
        ],
        "overlay_scenes": [
            {"id": "score_bug", "label": "Lower-Third Score Bug", "when": "Continuous compact bottom strip during live balls; keeps >85% of pitch clear"},
            {"id": "stinger", "label": "4 / 6 / Wicket Stinger", "when": "Auto-plays 3s animated wipe on boundaries or wickets, then returns cleanly to Score Bug"},
            {"id": "between_overs", "label": "Between-Overs Summary", "when": "Plays ONLY after completion of an over (field rotation) or drinks break; clears when next ball starts"},
            {"id": "scorecard", "label": "Innings Break / Summary Card", "when": "Full batting & bowling card displayed during Toss, Innings Break, or Post-Match"},
            {"id": "clean_feed", "label": "Clean Camera Feed", "when": "Temporarily hides all graphics for clean action replays or umpire reviews"},
        ],
        "environments": [
            {
                "id": "outdoor_daylight",
                "label": "Outdoor Daylight Ground (4G / Mobile Uplink)",
                "resolution": "1280x720",
                "fps": 30,
                "bitrate_kbps": 2500,
                "audio_profile": "Outdoor Wind/Crowd High-Pass Filter (-16 LUFS)",
                "contrast_theme": "high_contrast_sunlight",
                "notes": "Optimized 720p adaptive bitrate prevents frame drops on cellular stadium connections; dark-backed matte score bug ensures daylight legibility.",
            },
            {
                "id": "outdoor_floodlight",
                "label": "Day/Night Floodlight Stadium",
                "resolution": "1920x1080",
                "fps": 30,
                "bitrate_kbps": 4200,
                "audio_profile": "Boundary Effects + Commentary Desk Dual-Mix",
                "contrast_theme": "floodlight_neon",
                "notes": "Balanced evening exposure with animated boundary & wicket stingers.",
            },
            {
                "id": "ob_van_fiber",
                "label": "Dedicated OB Van / Fiber Uplink",
                "resolution": "1920x1080",
                "fps": 60,
                "bitrate_kbps": 6000,
                "audio_profile": "Broadcast Mixer Line-In (48kHz Stereo)",
                "contrast_theme": "broadcast_pro",
                "notes": "High-motion 60fps ball delivery capture via OBS or RTMP hardware relay.",
            },
        ],
    },
}


@router.get("/api/broadcast/capabilities")
def get_broadcast_capabilities(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    ffmpeg_path = shutil.which("ffmpeg")
    enabled_features = set()
    entitled_contexts = []
    if current_user:
        try:
            org = resolve_user_organisation(db, current_user)
            ent = evaluate_organisation_entitlements(db, org.id)
            enabled_features = set(ent.get("enabled_features", []))
        except Exception:
            enabled_features = set()
    else:
        enabled_features = {"auction_engine", "live_scoring", "broadcast_studio", "obs_integration"}

    if "auction_engine" in enabled_features:
        entitled_contexts.append("auction")
    if "live_scoring" in enabled_features:
        entitled_contexts.append("match")

    return {
        "rtmp_relay_available": bool(ffmpeg_path),
        "ffmpeg_configured": bool(ffmpeg_path),
        "active_streams": _active_broadcast_processes,
        "max_concurrent_streams": settings.MAX_BROADCAST_PROCESSES,
        "presets": STREAM_PRESETS,
        "broadcast_entitled": "broadcast_studio" in enabled_features,
        "obs_entitled": "obs_integration" in enabled_features,
        "sponsor_overlay_entitled": "sponsor_manager" in enabled_features,
        "entitled_contexts": entitled_contexts,
        "context_profiles": BROADCAST_CONTEXT_PROFILES,
        "camera_recommendations": [
            "Auction Stage: Position camera 6-8 ft behind the auctioneer podium keeping the lower 22% clear for bid/purse bars.",
            "Outdoor Pitch: Enable Outdoor Daylight profile for 720p/2500kbps cellular resilience and high-contrast sunlight score bug.",
            "Audio: Use clip-on lapel for Auctioneer calls; enable Wind High-Pass guidance for open-ground commentary.",
        ],
    }


@router.websocket("/ws/broadcast/stream")
async def rtmp_stream_relay(websocket: WebSocket):
    """Authenticated RTMP relay via FFmpeg with SSRF, concurrency, chunk-size, and duration guards."""
    global _active_broadcast_processes

    db = SessionLocal()
    ent_features: set[str] = set()
    try:
        user = authenticate_websocket(websocket, db)
        if not user:
            await websocket.close(code=4401, reason="Authentication required")
            return
        perms = get_user_permissions(user, db)
        role_name = user.role.name if user.role else ""
        if "*" not in perms and "broadcast.control" not in perms and role_name not in {"super_admin", "org_admin", "operator", "broadcast_operator"}:
            await websocket.close(code=4403, reason="Broadcast operator permission required")
            return
        try:
            org = resolve_user_organisation(db, user)
            ent = evaluate_organisation_entitlements(db, org.id)
            ent_features = set(ent["enabled_features"])
            if "broadcast_studio" not in ent_features:
                await websocket.close(code=4402, reason="Broadcast Studio feature is not entitled for your organisation")
                return
            max_streams = ent["limits"].get("max_broadcast_sessions")
            if isinstance(max_streams, int) and _active_broadcast_processes >= max_streams:
                await websocket.close(code=1013, reason="Organisation broadcast session limit reached")
                return
        except Exception:
            await websocket.close(code=4403, reason="Organisation entitlement check failed")
            return
    finally:
        db.close()

    async with _broadcast_lock:
        if _active_broadcast_processes >= settings.MAX_BROADCAST_PROCESSES:
            await websocket.close(code=1013, reason="Maximum concurrent broadcast streams reached")
            return
        _active_broadcast_processes += 1

    await websocket.accept()
    ffmpeg_path = shutil.which("ffmpeg")
    process = None

    try:
        init_raw = await asyncio.wait_for(websocket.receive_text(), timeout=15.0)
        if len(init_raw.encode("utf-8")) > settings.MAX_WS_MESSAGE_BYTES:
            await websocket.send_json({"status": "error", "message": "Initialization payload too large"})
            await websocket.close(code=1009)
            return

        cfg = json.loads(init_raw)
        stream_ctx = (cfg.get("context") or "auction").strip().lower()
        if stream_ctx == "auction" and "auction_engine" not in ent_features:
            await websocket.send_json({"status": "error", "message": "Bidding/Auction module is required to stream auction broadcasts"})
            await websocket.close(code=4402)
            return
        if stream_ctx == "match" and "live_scoring" not in ent_features:
            await websocket.send_json({"status": "error", "message": "Match Management module is required to stream live match broadcasts"})
            await websocket.close(code=4402)
            return
        try:
            rtmp_url = validate_rtmp_destination(cfg.get("rtmp_url") or "")
        except ValueError as val_err:
            await websocket.send_json({"status": "error", "message": str(val_err)})
            await websocket.close(code=1008)
            return

        if not ffmpeg_path:
            await websocket.send_json({
                "status": "error",
                "message": "FFmpeg is not installed on this server. Install ffmpeg for live RTMP relay, or use Local Recording.",
            })
            await websocket.close()
            return

        cmd = [
            ffmpeg_path,
            "-y",
            "-fflags", "+genpts",
            "-i", "pipe:0",
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-tune", "zerolatency",
            "-pix_fmt", "yuv420p",
            "-g", "60",
            "-b:v", "4500k",
            "-maxrate", "4500k",
            "-bufsize", "9000k",
            "-c:a", "aac",
            "-b:a", "128k",
            "-ar", "44100",
            "-f", "flv",
            rtmp_url,
        ]
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        started_at = time.monotonic()
        logger.info("Broadcast relay started by user_id=%s target=%s", user.id, sanitize_log_data(rtmp_url))
        await websocket.send_json({"status": "live", "message": "RTMP stream relay started"})

        while True:
            if time.monotonic() - started_at > settings.MAX_BROADCAST_DURATION_SECONDS:
                await websocket.send_json({"status": "error", "message": "Maximum stream duration reached"})
                break
            msg = await websocket.receive()
            if "bytes" in msg and msg["bytes"] is not None:
                chunk = msg["bytes"]
                if len(chunk) > settings.MAX_BROADCAST_CHUNK_BYTES:
                    await websocket.send_json({"status": "error", "message": "Media chunk exceeds size limit"})
                    break
                if process.stdin:
                    process.stdin.write(chunk)
                    await process.stdin.drain()
            elif msg.get("text") == "stop":
                break
    except WebSocketDisconnect:
        pass
    except asyncio.TimeoutError:
        try:
            await websocket.send_json({"status": "error", "message": "Broadcast initialization timed out"})
        except Exception:
            pass
    except Exception:
        logger.exception("Broadcast relay error for user_id=%s", user.id)
        try:
            await websocket.send_json({"status": "error", "message": "Broadcast relay encountered an unexpected error"})
        except Exception:
            pass
    finally:
        if process:
            try:
                if process.stdin:
                    process.stdin.close()
                await asyncio.wait_for(process.wait(), timeout=3.0)
            except Exception:
                try:
                    process.kill()
                    await process.wait()
                except Exception:
                    pass
        async with _broadcast_lock:
            _active_broadcast_processes = max(0, _active_broadcast_processes - 1)
