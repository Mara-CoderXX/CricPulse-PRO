# OBS Studio Broadcast Overlay Guide

Satuu Bidder Pro provides 6 transparent, 16:9, WebSocket-driven browser overlays designed for OBS Studio (1920x1080) with zero manual refreshing.

## Available Browser Source URLs

Replace `<HOST>` with `127.0.0.1:8000` (local) or `<LAN_IP>:8000` (network), and `1` with your tournament ID:

| Overlay | URL | Description |
| :--- | :--- | :--- |
| 1. Player Introduction | `http://<HOST>/overlay/1/intro` | Lower-left spotlight with photo, player code, role, base price, and career stats |
| 2. Live Bidding | `http://<HOST>/overlay/1/live` | Full lower-third live bidding bar with current bid, leading team, and countdown ring |
| 3. SOLD Animation | `http://<HOST>/overlay/1/sold` | Animated championship-gold celebration card with winning franchise and final price |
| 4. UNSOLD Animation | `http://<HOST>/overlay/1/unsold` | Animated UNSOLD card with player photo and base price |
| 5. Team Dashboard | `http://<HOST>/overlay/1/team` (or `/team/<teamId>`) | Franchise summary strip showing squad size, spent, and remaining purse |
| 6. Auction Summary | `http://<HOST>/overlay/1/summary` | Bottom summary ticker (Sold, Unsold, Remaining, Total Spending) |

## Step-by-Step OBS Configuration

1. Open **OBS Studio** and create scenes (e.g. `Live Bidding`, `Player Intro`, `SOLD Celebration`, `Break Summary`).
2. Under **Sources**, click **+** → **Browser**.
3. Name the source (e.g. `Satuu Bidder Pro Live Bidding`).
4. Paste the overlay URL from the **Broadcast / OBS** tab in Satuu Bidder Pro.
5. Set **Width** = `1920` and **Height** = `1080`.
6. Leave **Custom CSS** empty — every overlay enforces `background: transparent` automatically so your camera feed or studio background shows through cleanly.
7. Click **OK**. The overlay connects via WebSocket (`/ws/auction/1`) and updates in real time as bids arrive.
