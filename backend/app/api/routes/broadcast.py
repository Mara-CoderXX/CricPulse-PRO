import asyncio
import json
import shutil
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter(tags=["Broadcast Studio"])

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


@router.get("/api/broadcast/capabilities")
def get_broadcast_capabilities():
    ffmpeg_path = shutil.which("ffmpeg")
    return {
        "rtmp_relay_available": bool(ffmpeg_path),
        "ffmpeg_path": ffmpeg_path,
        "presets": STREAM_PRESETS,
        "camera_recommendations": [
            "Position primary camera 6-8 ft behind the auctioneer podium at chest/eye height for clean 16:9 framing.",
            "Keep the lower 22% of the camera frame clear for the animated IPL-style bidding lower-third bar.",
            "Use 30fps and 4,500 kbps bitrate on venue Wi-Fi or Ethernet for zero frame drops.",
            "Use a clip-on lapel or USB condenser mic connected to the Broadcast Studio laptop for crisp hammer calls.",
        ],
    }


@router.websocket("/ws/broadcast/stream")
async def rtmp_stream_relay(websocket: WebSocket):
    """Receives composited canvas MediaRecorder chunks over WebSocket and relays via FFmpeg to RTMP."""
    await websocket.accept()
    ffmpeg_path = shutil.which("ffmpeg")
    process = None

    try:
        init_raw = await websocket.receive_text()
        cfg = json.loads(init_raw)
        rtmp_url = (cfg.get("rtmp_url") or "").strip()
        if not rtmp_url.startswith(("rtmp://", "rtmps://")):
            await websocket.send_json({"status": "error", "message": "Invalid RTMP/RTMPS destination URL"})
            await websocket.close()
            return

        if not ffmpeg_path:
            await websocket.send_json({
                "status": "error",
                "message": "FFmpeg is not installed on this server. Install ffmpeg (apt install ffmpeg / brew install ffmpeg) for live RTMP relay, or use Local Recording.",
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
            stderr=asyncio.subprocess.PIPE,
        )
        await websocket.send_json({"status": "live", "message": "RTMP stream relay started"})

        while True:
            msg = await websocket.receive()
            if "bytes" in msg and msg["bytes"] is not None:
                if process.stdin:
                    process.stdin.write(msg["bytes"])
                    await process.stdin.drain()
            elif msg.get("text") == "stop":
                break
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        try:
            await websocket.send_json({"status": "error", "message": str(exc)})
        except Exception:
            pass
    finally:
        if process:
            try:
                if process.stdin:
                    process.stdin.close()
                await asyncio.wait_for(process.wait(), timeout=3.0)
            except Exception:
                process.kill()
