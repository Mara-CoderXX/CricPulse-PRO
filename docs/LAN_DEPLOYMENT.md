# Local Network (LAN) & Offline Tournament Deployment

Satuu Bidder Pro is engineered to run 100% offline on a local Wi-Fi router or Ethernet switch without external internet access. All fonts (`@fontsource`), icons, QR codes, and uploaded images are stored and served locally.

## Topology

1. **Central Server Laptop**: Runs the Satuu Bidder Pro FastAPI server (serving API, WebSockets, built React frontend, and local uploads on port `8000`).
2. **Auctioneer / Operator Laptop**: Opens `http://<SERVER_LAN_IP>:8000/auction/operator`.
3. **Team Table Laptops / Tablets**: Open `http://<SERVER_LAN_IP>:8000/team` (each team signs in with their `team_owner` or `team_bidder` credentials).
4. **Venue Projector / LED Screen**: Opens `http://<SERVER_LAN_IP>:8000/display/1` in fullscreen (`F11`).
5. **Broadcast / Streaming PC (OBS)**: Adds Browser Sources pointing to `http://<SERVER_LAN_IP>:8000/overlay/1/...`.

## Launching in Offline Single-Server Mode

From the project root:

```bash
./scripts/start_local.sh
```

The script automatically:
- Builds `frontend/dist` (if not already built) with locally bundled fonts and assets.
- Runs Alembic database migrations (`alembic upgrade head`).
- Prints the server's LAN IP address (e.g., `http://192.168.1.45:8000`) for all connected devices.
- Starts Uvicorn bound to `0.0.0.0:8000`.

## Firewall & Reliability Checklist

- Ensure macOS / Linux / Windows firewall allows inbound TCP traffic on port `8000`.
- Connect the central server laptop via Ethernet (or 5GHz Wi-Fi) to the venue router and disable OS sleep mode during the auction.
- Create periodic backups from **Admin HQ → LAN & Backups** or via `./scripts/backup_db.sh`.
