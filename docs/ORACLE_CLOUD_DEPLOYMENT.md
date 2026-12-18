# Oracle Cloud Free Tier + Free Domain Deployment Guide

Satuu Bidder Pro runs seamlessly on **Oracle Cloud Infrastructure (OCI) Always-Free ARM/AMD VMs** paired with a free domain (such as DuckDNS, Cloudflare, or No-IP) and automatic Let's Encrypt HTTPS via Caddy.

## 1. Provision Your Free Oracle Cloud VM

1. Create an **Always-Free Ampere ARM (up to 4 OCPUs / 24 GB RAM)** or **AMD Micro** Ubuntu 22.04/24.04 instance in Oracle Cloud.
2. In your Oracle VCN **Security List**, allow **Ingress TCP** on ports:
   - `80` (HTTP)
   - `443` (HTTPS + WSS WebSockets)
   - `22` (SSH)
3. Also open OS firewall ports inside Ubuntu:
   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```

## 2. Install Docker & FFmpeg (for Live YouTube/Instagram RTMP Streaming)

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2 ffmpeg
sudo usermod -aG docker $USER
```

*(Note: Installing `ffmpeg` on the backend container/host enables direct YouTube Live & Instagram Live RTMP streaming right from `/broadcast` without needing OBS!)*

## 3. Point Your Free Domain & Enable Free Auto-HTTPS

1. Point an `A` record on your free domain (e.g. `myauction.duckdns.org`) to your Oracle VM's Public IPv4 address.
2. From the downloaded **Satuu Bidder Pro Software Bundle (.zip)**, edit `Caddyfile`:
   ```caddy
   myauction.duckdns.org {
       reverse_proxy frontend:80
   }
   ```
3. Launch the stack:
   ```bash
   docker compose up -d --build
   docker compose -f docker-compose.yml -f docker-compose.oracle.yml up -d
   ```

## 4. Access Across Every OS

- **macOS & Windows**: Open `https://myauction.duckdns.org` in Chrome/Edge and click **Install App** (or run the local bundle scripts).
- **Android & iOS**: Open `https://myauction.duckdns.org` in Chrome/Safari and tap **Add to Home Screen** — Satuu Bidder Pro runs as an installable mobile/tablet app!
