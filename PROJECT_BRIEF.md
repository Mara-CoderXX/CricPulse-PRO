# CricPulse Pro — Project Brief

## 1. Stack
- **Frontend:** React `18.3.1`, TypeScript `5.7.2`, Tailwind CSS `3.4.16` (`postcss ^8.4.49`, `autoprefixer ^10.4.20`), React Router DOM `6.28.1`, Framer Motion `11.15.0`, Lucide React `0.468.0`, Radix UI (`dialog ^1.1.4`, `select ^2.1.4`, `switch ^1.1.2`, `tabs ^1.1.2`, `slot ^1.1.1`), `class-variance-authority ^0.7.1`, `clsx ^2.1.1`, `tailwind-merge ^2.6.0`.
- **State & Realtime:** Zustand `5.0.2`, TanStack React Query `5.62.7`, native `WebSocket` (`/ws/auction/:id`, `/ws/public/auction/:id`, `/ws/match/:id`, `/ws/public/match/:id`, `/ws/broadcast/relay`) + TanStack polling (`8s`–`12s` on team/OBS fallback).
- **Build & Test:** Vite (`@vitejs/plugin-react ^4.3.4`), Vitest `2.1.8`, `@testing-library/react ^16.1.0`, `jsdom ^25.0.1`.
- **Backend:** Python `3.12`, FastAPI `>=0.115.0`, Uvicorn `>=0.32.0`, SQLAlchemy `>=2.0.36`, Alembic `>=1.14.0`, Pydantic `>=2.10.0`, PyJWT `>=2.10.0`, bcrypt `>=4.2.0`, httpx `>=0.28.0`, `psycopg2-binary >=2.9.10` (PostgreSQL/SQLite WAL), pytest `>=8.3.0`; optional Redis & FFmpeg.

## 2. Folder Map
```text
.
├── backend/                     # FastAPI API, WebSockets, SQLAlchemy models & pytest suite
│   ├── alembic/versions/        # Database schema migrations
│   ├── app/
│   │   ├── api/routes/          # 16 REST/WS route modules (auction, matches, broadcast, seller, payments)
│   │   ├── core/                # Config, DB session, JWT/RBAC, TOTP MFA, rate limits, logging
│   │   ├── models/              # ORM models (tenant, commercial, auction, match, snapshot, seller)
│   │   ├── schemas/             # Pydantic schemas
│   │   ├── services/            # Domain logic (auction_engine, entitlements, payments, feature_registry, ws_manager)
│   │   └── tests/               # Backend pytest suite (33 tests)
│   ├── backups/                 # SQLite backup files
│   └── uploads/                 # Media (logos/, players/, qrcodes/) and auth-gated docs/
├── frontend/                    # React + Vite + TypeScript SPA
│   ├── public/                  # SVG icons & PWA manifest
│   └── src/
│       ├── components/          # UI shell (Layout, Primitives, MotionScenes, BroadcastCards, seller/)
│       ├── lib/                 # API client (api.ts), smartCart, razorpay, INR/WS utilities
│       ├── pages/               # 20 route pages (operator, display, OBS, matches, seller, buyers, settings)
│       ├── stores/              # 6 Zustand stores (auth, auction, entitlements, theme, sellerTheme, toasts)
│       ├── test/                # Vitest specs (18 tests)
│       └── types/               # TypeScript domain interfaces
├── seller_platform/             # External storefront/licensing microservice & React UI
├── scripts/                     # Local startup & SQLite backup/restore scripts
└── docs/                        # Audit, deployment, onboarding, snapshot & seller documentation
```

## 3. Screens & Routes
- `/` (`LiveHubPage`): Entitlement-aware hub toggling Bidding vs Match standings (`Layout`, `CountdownRing`, `BidPulseWave`, `SoldCelebrationGraphic`, `UnsoldStampGraphic`).
- `/buyers` (`BuyersPage`): Public showcase, interactive auction/match/QR/broadcast demo sandbox, smart-cart checkout modal, sales enquiry form.
- `/login`, `/forgot-password` (`AuthPages`): Password/OAuth login, demo quick-login, password reset.
- `/register/player` (`PlayerRegisterPage`), `/register/team` (`TeamRegisterPage`): Tokenized QR player signup and bidder-pass activation.
- `/bidding/players` (`PlayerRegistrationDeskPage`), `/bidding/teams` (`TeamRegistrationDeskPage`): Desk QR issuance/approval and bidder-pass management.
- `/auction/operator` (`AuctionOperatorPage`): 3-column auction desk (`StadiumLightSweep`, `CountdownRing`, `BidPulseWave`, SOLD/UNSOLD cards, queue, paddle triggers).
- `/display/:tournamentId` (`PublicDisplayPage`): Projector view (`PlayerIntroWalkOn`, live stage, SOLD/UNSOLD graphics, `TeamPurseSpotlight`, `AuctionSummaryBoard`, purse strip).
- `/overlay/:tournamentId/{intro,live,sold,unsold,team,team/:teamId,summary}` (`ObsOverlayPage`): Transparent `obs-mode` auction OBS scenes.
- `/overlay/match/:matchId/{live,between-overs,scorecard}` (`MatchObsOverlayPage`): Transparent match OBS overlay (`3.2s` 4/6/Wicket stingers, score bug, between-overs card).
- `/matches` (`MatchCenterPage`): Fixtures, toss, ball-by-ball scorer, scorecards, clean squads, points table.
- `/broadcast` (`BroadcastControlPage`): Dual-context 16:9 Canvas compositor, camera/screen capture, MediaRecorder, RTMP relay.
- `/team` (`TeamDashboardPage`), `/player` (`PlayerDashboardPage`): Franchise bidding pad + bidder nomination; player profile/pass status.
- `/admin`, `/settings`, `/onboarding`: Org dashboard (`AdminDashboardPage`), tiered settings + smart cart (`SettingsPage`), 8-step wizard (`OnboardingPage`).
- `/analytics`, `/operations`, `/tournament/:tournamentId`, `/seller`: Stats (`AnalyticsPage`), sponsors/finance (`SponsorshipFinancePage`), public tournament page (`PublicTournamentPage`), isolated seller portal (`SellerPortalPage`, `SellerNav`).

## 4. UI Components That Need Animation
- `CountdownRing` (`frontend/src/components/BroadcastCards.tsx`): SVG countdown ring/digit driven by `remaining`, `total`, `size`; CSS `transition-all duration-500` + `animate-pulse` (`<=5s`).
- `BidPulseWave` (`frontend/src/components/MotionScenes.tsx`): Expanding amber ring driven by `triggerKey` (`current_bid`); Framer Motion scale/opacity (`0.65s`).
- `PlayerIntroWalkOn` (`frontend/src/components/MotionScenes.tsx`): Walk-on card + `4.5s` auto-start bar driven by `player`, `active_overlay`; Framer Motion slide, sweep, linear width.
- `SoldCelebrationGraphic` & `UnsoldStampGraphic` (`frontend/src/components/MotionScenes.tsx`): Hammer drop/sparkles and stamp driven by `last_result`; Framer Motion spring scale/rotate.
- `TeamPurseSpotlight` & `AuctionSummaryBoard` (`frontend/src/components/MotionScenes.tsx`): Purse meter & standings grid driven by `teams`, `stats`, `spotlightTeam`; Framer Motion fade/width transitions.
- Match Score Bug & Stingers (`frontend/src/pages/ObsOverlaysPage.tsx`): Score bug, end-of-over card, `3.2s` 4/6/Wicket stingers driven by `wsMatch`, `stinger`, `activeScene`; `AnimatePresence mode="wait"`.
- Live Score Card (`frontend/src/pages/MatchCenterPage.tsx`): Innings counter driven by `currentInn`; Framer Motion `scale: 0.96 -> 1`.
- `LiveHubPage` Lot & Purse Bar (`frontend/src/pages/LiveHubPage.tsx`): Active lot & purse bar driven by `state.current_player`, `teams`; Framer Motion entrance + CSS `duration-500`.
- `BroadcastControlPage` Canvas (`frontend/src/pages/BroadcastControlPage.tsx`): 16:9 Canvas compositor driven by `animStateRef`, `matchStinger`; raw `requestAnimationFrame`.
- `ToastContainer`, `Button`, Modals, Drawers (`BroadcastCards.tsx`, `Primitives.tsx`, `SellerNav.tsx`): Driven by `toasts`, hover/open state; `transition-colors` on buttons/sidebar, **none** on toasts/modals.

## 5. Data & Events Flow
- **Auction State:** `useAuctionStore` (`frontend/src/stores/useAuctionStore.ts`) fetches `GET /api/auction/:id/state`, opens `/ws/auction/:id` or `/ws/public/auction/:id`, verifies monotonic `seq` (sending `"sync"` and setting `isStale` on gaps), and merges `countdown_remaining`, `teams`, or full `AuctionState`.
- **Match State:** `MatchCenterPage` and `MatchObsOverlayPage` pair TanStack Query (`GET /api/matches/:id`) with `/ws/match/:id` or `/ws/public/match/:id`. `MatchCenterPage` refetches on WS updates; `MatchObsOverlayPage` sets `wsMatch` directly and checks `inn.last_ball.id` for `3.2s` boundary/wicket stingers.

**Discrete Events:**
- `state.sync`: Connect / `"sync"` resync (`routes/auction.py` -> `useAuctionStore`).
- `auction.started`, `auction.paused`, `auction.resumed`: Session toggles (`auction_engine.py` -> `useAuctionStore`).
- `player.selected`, `player.next`, `queue.updated`: Lot load; `schedule_intro_to_live` runs `4.5s` delay (`auction_engine.py`, `auction.py` -> `useAuctionStore`).
- `countdown.updated`: 1s timer tick (`auction_engine.py` -> `useAuctionStore` -> `CountdownRing`).
- `bid.placed`: DB-locked bid (`auction_engine.py` -> `useAuctionStore` -> `BidPulseWave`).
- `player.sold`, `player.unsold`, `team.purse.updated`: Hammer result & purses (`auction_engine.py` -> SOLD/UNSOLD graphics).
- `bid.updated`, `overlay.updated`: Undo or scene switch (`auction_engine.py`, `auction.py` -> `PublicDisplayPage`, `ObsOverlayPage`).
- `match.sync`, `match.updated`: Connect, toss, ball scored/undone, innings end, overlay switch (`routes/matches.py` -> `MatchCenterPage`, `MatchObsOverlayPage`, `BroadcastControlPage`). Boundaries (`4`/`6`), wickets (`is_wicket`), and over completion (`inn.is_over_break`) are derived from `match.updated`.

## 6. Design Tokens
- **Themes (`frontend/src/index.css`, `useThemeStore.ts`):** `light` (`#f8fafc` canvas, `#ffffff` surface, `#0f172a` text, `#0284c7` primary), `night` (`#0b0f17`, `#131a26`, `#38bdf8`), `gold` (`#121016`, `#1b1824`, `#f59e0b`), `emerald` (`#091310`, `#10201b`, `#10b981`). Seller portal scopes independent `--seller-accent` (`amber|sky|emerald|violet`) and `--seller-sidebar-bg` (`surface|obsidian|slate`).
- **Tailwind Palette (`tailwind.config.js`):** `stadium.{950..700}`, `electric.{blue:#00D4FF, purple:#7C3AED, violet:#A855F7}`, `gold.{400:#FACC15, 500:#F59E0B}`.
- **Fonts:** `Inter` (`sans`), `Rajdhani` (`display`, 600/700), `JetBrains Mono` (`mono`, `tabular-nums`) via local `@fontsource/*`.
- **Spacing & Team Colors:** Tailwind scale (`p-3`–`p-10`, `rounded-xl`/`2xl`, 1px borders). Dynamic `Team.primary_color` / `secondary_color` (demo seeds: `#F59E0B`, `#00D4FF`, `#A855F7`, `#10B981`, `#EF4444`, `#38BDF8`).

## 7. Existing Animation Code
- `frontend/src/components/MotionScenes.tsx`: Framer Motion auction scenes (`StadiumLightSweep`, `BidPulseWave`, `SoldCelebrationGraphic`, `UnsoldStampGraphic`, `PlayerIntroWalkOn`, `TeamPurseSpotlight`, `AuctionSummaryBoard`).
- `frontend/src/pages/PublicDisplayPage.tsx`: `AnimatePresence mode="wait"` projector scene switching and bid animations.
- `frontend/src/pages/ObsOverlaysPage.tsx`: Transparent OBS `AnimatePresence` overlays for auction scenes and match score bug/stingers.
- `frontend/src/pages/AuctionOperatorPage.tsx`: Framer Motion player slide-in, bid bump, and SOLD/UNSOLD modal stage.
- `frontend/src/pages/MatchCenterPage.tsx`: `motion.div` scale pulse on live score updates.
- `frontend/src/pages/LiveHubPage.tsx`: `motion.div` lot entrance, `BidPulseWave`, and CSS purse progress bar.
- `frontend/src/components/BroadcastCards.tsx`: SVG `CountdownRing` stroke transition (`duration-500`) + `animate-pulse`.
- `frontend/src/pages/BroadcastControlPage.tsx`: Canvas 2D `requestAnimationFrame` broadcast compositor loop.
- `frontend/src/index.css` & `tailwind.config.js`: `pulse-slow` (`3s`), `.scorebug-edge` clip-path, `transition-colors` utilities.

## 8. Constraints
- **Core Contracts:** Preserve atomic DB-locked bidding, idempotent bid keys, integer-paise math, REST/WS schemas (`AuctionState`, `seq` resync, `/ws/public/*` PII redaction), server-side RBAC + entitlements + usage limits, and separation of Bidding, Match, and Broadcast modules.
- **Deployment:** Must work in offline LAN (SQLite WAL, local uploads, bundled fonts) and Docker/PostgreSQL production without extra cloud dependencies.
- **Performance Targets & Browsers:** Formal latency/FPS SLAs and `browserslist` targets are `unknown` (unspecified in repo). Assumes ES-module React 18 browsers with `WebSocket`, `backdrop-filter`, and `Canvas` (`MediaRecorder`/`captureStream` where supported) across `375px` mobile to `1920x1080` projector/OBS views.

## 9. Known Problems
- **Abrupt Pop-Ins:** `ToastContainer`, `BuyersPage` checkout modal, `SellerPortalPage` menus, and tabs in `AdminDashboardPage`/`SettingsPage` appear/disappear without transitions.
- **Static Boxy Lists:** Queue rows (`AuctionOperatorPage`), footer purse cards (`PublicDisplayPage`), and over ball chips (`MatchCenterPage`) snap without layout/stagger motion.
- **Coarse Counters & Hardcoded Colors:** `CountdownRing` steps at `duration-500` on 1s ticks, bid numbers remount-scale instead of smoothly interpolating, and `ObsOverlaysPage.tsx`/`BroadcastCards.tsx` hardcode dark/neon hex values outside theme CSS vars.
- **Canvas vs DOM Drift:** `BroadcastControlPage` draws overlays imperatively on Canvas 2D separately from `MotionScenes.tsx`, diverging visually between RTMP streams and OBS browser sources.

## Code Excerpts

### Representative Component (`frontend/src/components/ui/Primitives.tsx`)
```tsx
export function Card({
  className,
  glow = false,
  children,
}: {
  className?: string;
  glow?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn(glow ? "broadcast-card-glow" : "broadcast-card", "rounded-xl", className)}>
      {children}
    </div>
  );
}
```

### Event Handler (`frontend/src/stores/useAuctionStore.ts`)
```tsx
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          const { event, data } = payload;
          if (!event || event === "pong") return;

          if (event === "countdown.updated") {
            set((s) => ({
              lastEvent: event,
              state: s.state
                ? { ...s.state, countdown_remaining: data.countdown_remaining }
                : s.state,
            }));
            return;
          }

          const incomingSeq = typeof data?.seq === "number" ? data.seq : null;
          const prevSeq = get().lastSeq;

          if (event !== "state.sync" && incomingSeq !== null) {
            if (incomingSeq < prevSeq) {
              return; // Ignore out-of-order stale frame
            }
            if (prevSeq > 0 && incomingSeq > prevSeq + 1) {
              // Gap detected -> resync cleanly
              set({ isStale: true });
              if (ws.readyState === WebSocket.OPEN) {
                ws.send("sync");
              } else {
                get().refreshState(tournamentId).catch(() => {});
              }
              return;
            }
          }
```

### Existing Animation (`frontend/src/components/MotionScenes.tsx`)
```tsx
export function BidPulseWave({ triggerKey }: { triggerKey: string | number }) {
  return (
    <motion.div
      key={triggerKey}
      initial={{ scale: 0.78, opacity: 0.85 }}
      animate={{ scale: 1.25, opacity: 0 }}
      transition={{ duration: 0.65, ease: "easeOut" }}
      className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-amber-400"
    />
  );
}
```
