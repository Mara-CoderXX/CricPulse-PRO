import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  DatabaseBackup,
  Gavel,
  Globe,
  MonitorPlay,
  Radio,
  Shield,
  Users,
} from "lucide-react";
import { Card } from "@/components/ui/Primitives";

const CHAPTERS = [
  {
    id: "license",
    step: "01",
    title: "License Activation & Remember-User",
    icon: CreditCard,
    summary: "Bind your commercial license to the Super Admin account so the server remembers your subscription.",
    walkthrough: [
      "Obtain your License Key (e.g. CRIC-DIST-XXXX-XXXX) from your vendor purchase receipt on the Seller Store.",
      "In Super Admin -> Subscription tab, paste the key into 'Activate License Key' and submit.",
      "The server links the license to your Super Admin account and issues a persistent remember token. Even after browser refreshes or server restarts, your license remains remembered.",
      "Once active, you can create tournaments and start live auctions. If a license is revoked or expired, live auction start returns a subscription warning until renewed.",
    ],
    example: "Example: District Pro (₹34,999 / 180 days) unlocks up to 10 tournaments, 24 teams, 600 players, and full YouTube/Instagram live streaming.",
    pitfall: "Never share your Super Admin password with table bidders — create Operator or Team accounts instead.",
  },
  {
    id: "roles",
    step: "02",
    title: "The 5 Streamlined Roles",
    icon: Shield,
    summary: "Clean separation of duties so operators and franchise tables aren't overwhelmed.",
    walkthrough: [
      "1. Super Admin: Full control — Subscription licensing, creating tournaments, user accounts, database backups/restores, and this Guide.",
      "2. Operator: Runs tournament day — approves Teams & Players, builds the auction queue, operates the Live Auction Console (Start/Pause/Bid/SOLD/UNSOLD/Undo), and runs the Broadcast Studio.",
      "3. Team: Franchise owners & bidders — view purse/squad, nominate sub-bidders, and place live bids on their Team Portal (/team).",
      "4. Player: Self-registers profile/stats/photo, views QR pass, and tracks approval & winning bid (/player).",
      "5. Viewer: Public read-only access to the Live Hub and Projector Display (/display/1).",
    ],
    example: "On auction day: 1 Operator sits at the main console, 1 Laptop runs /display/1 on the projector, and each franchise table opens /team on an iPad, Android tablet, or laptop.",
    pitfall: "Only active Team Bidders on an APPROVED team can place bids; unapproved teams are automatically blocked by the backend.",
  },
  {
    id: "prep",
    step: "03",
    title: "Tournament Setup, Approvals & Queue",
    icon: Users,
    summary: "Configure purse rules, approve teams & players, import CSVs, and build your auction order.",
    walkthrough: [
      "Go to Tournament & Rules: set Initial Purse (e.g. ₹1,00,00,000 = ₹1 Cr), Min/Max Squad Size (e.g. 11–18), and Countdown Timer (e.g. 30 seconds).",
      "Go to Teams: review pending team registrations and click Approve. Approval automatically credits their initial purse in the immutable Purse Ledger.",
      "Go to Players: review players, pick their Category & Base Price (e.g. ₹5,00,000 for Marquee, ₹2,00,000 for Batsmen), or bulk-import via CSV.",
      "Click 'Enqueue All Approved' in Players or Queue & Users to line up every eligible player into numbered Lots (LOT-001, LOT-002...).",
    ],
    example: "Example Purse Rule: If Initial Purse is ₹1,00,00,000 and a team buys 1 player for ₹12,50,000, the server immediately locks Remaining Purse at ₹87,50,000.",
    pitfall: "Always click 'Enqueue All Approved' after approving late-registrant players so they appear in the live auction queue.",
  },
  {
    id: "live",
    step: "04",
    title: "Conducting Live Bidding & Emergency Undo",
    icon: Gavel,
    summary: "Run high-speed IPL-style bidding safely with concurrency protection and instant undo.",
    walkthrough: [
      "Open Auction Console (/auction/operator) and click 'Start Bidding'. Lot #1 appears immediately on all connected screens, Team Portals, Projector Display, and Broadcast Studio.",
      "Teams tap 'BID' on their Team Portal, OR the Operator clicks '+ Bid' beside any franchise in the right-hand panel when paddles go up in the room.",
      "Every bid resets the countdown timer (configurable) and enforces tiered increments + purse limits on the backend.",
      "When bidding closes, click 'DECLARE SOLD' (assigns player to squad & deducts purse) or 'MARK UNSOLD'. Then click 'Next Player'.",
      "MISTAKE RECOVERY: Click 'Undo' to reverse the latest bid on the active player, OR if you clicked SOLD/UNSOLD by mistake, click 'Undo' immediately afterward to refund the team's purse and put the player back on stage!",
    ],
    example: "Simultaneous Clicks: If two teams click BID at the exact same millisecond for ₹10,00,000, the server lock accepts the first and cleanly rejects the second with the updated minimum bid.",
    pitfall: "Never manually edit database files mid-auction; always use the built-in Undo button so the Purse Ledger stays balanced.",
  },
  {
    id: "broadcast",
    step: "05",
    title: "Built-In Broadcast Studio (YouTube / Instagram)",
    icon: Radio,
    summary: "Stream live with camera + animated IPL graphics without installing OBS.",
    walkthrough: [
      "Open Broadcast Studio (/broadcast). Click 'Connect Camera' to attach your USB webcam or DSLR capture card, or 'Share Screen' / 'Studio Backdrop'.",
      "Use the Scene buttons (Player Intro, Live Bidding, SOLD Celebration, UNSOLD Stamp, Team Purse, Summary) — the 16:9 Program Output Monitor composites live IPL graphics over your camera feed.",
      "To Record Offline: Click 'Record Locally' and download the .webm video file after the auction.",
      "To Go Live on YouTube or Instagram: Select your platform preset (auto-fills RTMP server URL), paste your Stream Key from YouTube Studio or Instagram Live Producer, and click 'GO LIVE NOW'.",
    ],
    example: "Camera Placement Tip: Keep the camera 6–8 ft from the auctioneer podium and leave the bottom 22% of the shot clear so the animated bidding bar never covers faces.",
    pitfall: "Live RTMP relay requires `ffmpeg` installed on the host/Oracle server; local recording works in every modern browser even without `ffmpeg`.",
  },
  {
    id: "deploy",
    step: "06",
    title: "Multi-OS, Oracle Cloud & Backups",
    icon: Globe,
    summary: "Run across Mac, Windows, Android, iOS, Offline Venue LAN, or Oracle Free Tier Cloud.",
    walkthrough: [
      "Oracle Cloud Free Tier + Free Domain: Deploy using Docker Compose + Caddyfile from your downloaded Software Bundle (.zip) to get automatic free HTTPS on your domain.",
      "Offline Venue LAN Mode: Run `./scripts/start_local.sh` on one host laptop. Open LAN & Backups tab to copy the `http://192.168.x.x:8000` URL for all tables and the projector.",
      "Android & iOS Tablets: Open the server URL in Chrome (Android) or Safari (iOS) and tap 'Add to Home Screen' to install Satuu Bidder Pro as a full-screen app.",
      "Disaster Recovery: Click 'Create Backup Now' in LAN & Backups before the auction starts and at every tea break. Super Admin can restore any snapshot in one click.",
    ],
    example: "Hybrid Resilience: Even if a tablet loses Wi-Fi mid-bid and reconnects 10 seconds later, the WebSocket automatically triggers `state.sync` to restore exact bid & timer state.",
    pitfall: "Disable laptop sleep/hibernation on the host machine before starting a live tournament.",
  },
];

export function SuperAdminUserGuide() {
  const [activeId, setActiveId] = useState("license");
  const current = CHAPTERS.find((c) => c.id === activeId) || CHAPTERS[0];
  const ActiveIcon = current.icon;

  return (
    <div className="space-y-6">
      {/* Visual End-to-End Pipeline Diagram */}
      <Card glow className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase text-theme-primary">
            <BookOpen className="h-5 w-5 text-sky-500" /> Interactive Super Admin Playbook
          </h2>
          <span className="text-xs text-theme-muted">Click any stage below to inspect step-by-step instructions</span>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          {CHAPTERS.map((ch, idx) => {
            const Icon = ch.icon;
            const selected = ch.id === activeId;
            return (
              <button
                key={ch.id}
                onClick={() => setActiveId(ch.id)}
                className={`relative flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                  selected
                    ? "border-sky-500 bg-sky-500/15 shadow-md"
                    : "surface-inset hover:border-sky-500/40"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-mono text-xs font-bold text-sky-500">STEP {ch.step}</span>
                  <Icon className={`h-4 w-4 ${selected ? "text-amber-500" : "text-theme-muted"}`} />
                </div>
                <div className="mt-1.5 font-display text-sm font-bold leading-tight text-theme-primary">
                  {ch.title}
                </div>
                {idx < CHAPTERS.length - 1 && (
                  <ArrowRight className="hidden lg:block absolute -right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-theme-muted z-10" />
                )}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Detailed Selected Chapter Walkthrough */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8 p-6 space-y-5">
          <div className="flex items-center gap-3 border-b border-[var(--border-color)] pb-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500">
              <ActiveIcon className="h-6 w-6" />
            </div>
            <div>
              <div className="font-mono text-xs font-bold text-sky-500">STAGE {current.step}</div>
              <h3 className="font-display text-2xl font-bold uppercase text-theme-primary">{current.title}</h3>
              <p className="text-xs text-theme-muted">{current.summary}</p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-theme-muted">
              Step-by-Step Procedure
            </div>
            {current.walkthrough.map((line, idx) => (
              <div key={idx} className="surface-inset flex items-start gap-3 rounded-xl p-3.5 text-sm text-theme-primary">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500 text-xs font-bold text-white">
                  {idx + 1}
                </span>
                <p className="leading-relaxed text-xs sm:text-sm text-theme-secondary">{line}</p>
              </div>
            ))}
          </div>
        </Card>

        <div className="lg:col-span-4 space-y-4">
          <Card className="p-5 space-y-2 border-emerald-500/35">
            <div className="flex items-center gap-2 font-display text-lg font-bold uppercase text-emerald-500">
              <CheckCircle2 className="h-5 w-5" /> Practical Example
            </div>
            <p className="text-xs leading-relaxed text-theme-secondary">{current.example}</p>
          </Card>

          <Card className="p-5 space-y-2 border-amber-500/35">
            <div className="flex items-center gap-2 font-display text-lg font-bold uppercase text-amber-500">
              <AlertTriangle className="h-5 w-5" /> Operator Watchout
            </div>
            <p className="text-xs leading-relaxed text-theme-secondary">{current.pitfall}</p>
          </Card>

          <Card className="p-5 space-y-2">
            <div className="flex items-center gap-2 font-display text-lg font-bold uppercase text-theme-primary">
              <MonitorPlay className="h-5 w-5 text-purple-500" /> Quick URL Map
            </div>
            <div className="space-y-1.5 font-mono text-[11px] text-sky-500">
              <div>/admin · Super Admin &amp; Operations</div>
              <div>/auction/operator · Live Auction Floor</div>
              <div>/broadcast · Built-in Camera &amp; Stream Studio</div>
              <div>/team · Team Owner &amp; Bidder Pad</div>
              <div>/display/1 · Full-Screen Projector Display</div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
