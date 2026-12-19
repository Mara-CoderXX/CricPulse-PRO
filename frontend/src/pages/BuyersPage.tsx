import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Award,
  CheckCircle2,
  CreditCard,
  Gavel,
  Layers,
  MonitorPlay,
  Plus,
  QrCode,
  Radio,
  RotateCcw,
  ShoppingCart,
  Sliders,
  Trophy,
  Undo2,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { apiFetch } from "@/lib/api";
import { openRazorpayCheckout } from "@/lib/razorpay";
import { analyzeCart, evaluateAddonToggle } from "@/lib/smartCart";
import { formatINR } from "@/lib/utils";
import { useToastStore } from "@/stores/useToastStore";
import { Badge, Button, Card, Input, Select } from "@/components/ui/Primitives";

const SAMPLE_DEMO_PLAYERS = [
  { id: 1, name: "Aarav Sharma", role: "Batsman", rating: "State MVP · Avg 43.8 · SR 148.6", base: 500000 },
  { id: 2, name: "Rohan Verma", role: "All-Rounder", rating: "Left-Arm Pace · 64 Wkts · 1,480 Runs", base: 400000 },
  { id: 3, name: "Siddhant Nair", role: "Bowler", rating: "Slow Left-Arm · Econ 6.2 · 67 Wkts", base: 250000 },
];

const INITIAL_DEMO_TEAMS = [
  { id: 1, name: "Deccan Strikers", short: "DS", purse: 10000000, players: 3 },
  { id: 2, name: "Gramin United", short: "GU", purse: 9450000, players: 4 },
  { id: 3, name: "Konkan Titans", short: "KT", purse: 8900000, players: 5 },
];

const FAQS = [
  {
    q: "Is CricPulse suitable for small village or school tournaments?",
    a: "Yes. Start in Simple Mode on Bidding Only or Match Management Only without seeing broadcast consoles, federation hierarchies, or complex financial ledgers.",
  },
  {
    q: "Can we buy Player Auctions without Match Management, or vice-versa?",
    a: "Yes. Bidding, Broadcast Studio, and Match Management are completely independent modules. When both are active, Auction purses stay isolated from Match scorecards.",
  },
  {
    q: "How do free trials work if offered on a plan?",
    a: "Trials are only shown on plans where enabled by the Seller Control Centre. Click 'Request Trial / Quote' on any plan to have our onboarding desk activate your trial workspace.",
  },
  {
    q: "How does Broadcasting differ between live auctions and live matches?",
    a: "Auction Broadcasts spotlight player lots, live bids, and purse strips. Match Broadcasts show a compact pitch-safe score bug during play, play 3s 4/6/Wicket stingers, and hold End-of-Over cards ONLY between overs.",
  },
  {
    q: "Does CricPulse run on venue Wi-Fi without reliable internet?",
    a: "Yes. Our Offline LAN profile runs on a single laptop server over venue Wi-Fi using SQLite WAL and local projector displays.",
  },
];

export function BuyersPage() {
  const { push } = useToastStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: catalogue, isLoading } = useQuery({
    queryKey: ["buyers-public-catalogue"],
    queryFn: () => apiFetch<any>("/public/catalogue"),
  });
  const { data: paymentCfg } = useQuery({
    queryKey: ["payments-config"],
    queryFn: () => apiFetch<any>("/payments/config"),
  });
  const [cartEditionCode, setCartEditionCode] = useState<string | null>(null);
  const [cartAddonCodes, setCartAddonCodes] = useState<string[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutCycle, setCheckoutCycle] = useState<"monthly" | "annual">("monthly");
  const [checkoutBuyer, setCheckoutBuyer] = useState({
    full_name: "",
    email: "",
    organisation_name: "",
    organisation_type: "local_organiser",
  });
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [provisionedReceipt, setProvisionedReceipt] = useState<any | null>(null);

  const smartCart = analyzeCart({
    editions: catalogue?.editions || [],
    addons: catalogue?.addons || [],
    features: catalogue?.features || [],
    cartEditionCode,
    cartAddonCodes,
    billingCycle: checkoutCycle,
    requireEdition: true,
  });

  React.useEffect(() => {
    const pStatus = searchParams.get("payment_status");
    const prov = searchParams.get("provider");
    const txn = searchParams.get("txn");
    const sessId = searchParams.get("session_id");
    if (pStatus === "success" && prov === "stripe" && txn) {
      apiFetch("/payments/checkout/verify", {
        method: "POST",
        body: JSON.stringify({ transaction_uid: txn, provider: "stripe", stripe_session_id: sessId }),
      })
        .then((res) => {
          setProvisionedReceipt(res);
          push({ title: "Workspace Activated!", description: `Transaction ${res.transaction_uid} verified.`, variant: "success" });
        })
        .catch((err: any) => {
          push({ title: "Payment Verification Failed", description: err.message, variant: "error" });
        })
        .finally(() => {
          searchParams.delete("payment_status");
          searchParams.delete("provider");
          searchParams.delete("txn");
          searchParams.delete("session_id");
          setSearchParams(searchParams, { replace: true });
        });
    }
  }, [searchParams]);

  // 100% Isolated Client-Side Sandbox State (never mutates customer DB!)
  const [demoTab, setDemoTab] = useState<"auction" | "qr_desk" | "match" | "broadcast" | "modes">("auction");

  // Auction sandbox state
  const [demoPlayerIdx, setDemoPlayerIdx] = useState(0);
  const [demoTeams, setDemoTeams] = useState(INITIAL_DEMO_TEAMS);
  const [currentBid, setCurrentBid] = useState(500000);
  const [highestTeamIdx, setHighestTeamIdx] = useState<number | null>(null);
  const [bidHistory, setBidHistory] = useState<Array<{ team: string; amount: number }>>([]);
  const [soldMessage, setSoldMessage] = useState<string | null>(null);

  // QR Registration sandbox state
  const [qrName, setQrName] = useState("Kabir Deshmukh");
  const [qrQueue, setQrQueue] = useState<Array<{ id: number; name: string; role: string; status: string; dup?: string }>>([
    { id: 101, name: "Vikram Joshi", role: "All-Rounder", status: "pending", dup: "Matches phone +91-98xxx-1204 in Trial Batch" },
    { id: 102, name: "Harsh Patel", role: "Wicketkeeper", status: "approved" },
  ]);

  // Live Match Scorer sandbox state
  const [matchRuns, setMatchRuns] = useState(142);
  const [matchWickets, setMatchWickets] = useState(3);
  const [matchBalls, setMatchBalls] = useState(100); // 16.4 ov
  const [recentOverBalls, setRecentOverBalls] = useState<string[]>(["1", "4", "W", "1"]);
  const [lastCom, setLastCom] = useState("16.4: Nair to Sharma — FOUR! Driven cleanly past extra cover.");
  const targetScore = 168;

  // Adaptive Broadcast Preview state
  const [broadcastDemoMode, setBroadcastDemoMode] = useState<"match" | "auction">("match");
  const [matchOverlayCue, setMatchOverlayCue] = useState<"score_bug" | "stinger_four" | "between_overs" | "clean_feed">("score_bug");

  // Modes Preview
  const [modePreview, setModePreview] = useState<"simple" | "professional">("simple");

  // Sales Inquiry State
  const [inquiry, setInquiry] = useState({
    full_name: "",
    email: "",
    organisation_name: "",
    organisation_type: "local_organiser",
    interested_package: "bidding_broadcast",
    notes: "",
  });
  const [inquiryRef, setInquiryRef] = useState<string | null>(null);

  const demoPlayer = SAMPLE_DEMO_PLAYERS[demoPlayerIdx];

  const handleSimulatedBid = (teamIdx: number) => {
    const nextAmt = highestTeamIdx === null ? demoPlayer.base : currentBid + 50000;
    if (demoTeams[teamIdx].purse < nextAmt) return;
    setCurrentBid(nextAmt);
    setHighestTeamIdx(teamIdx);
    setBidHistory((prev) => [{ team: demoTeams[teamIdx].name, amount: nextAmt }, ...prev.slice(0, 4)]);
    setSoldMessage(null);
  };

  const handleUndoBid = () => {
    if (bidHistory.length <= 1) {
      setCurrentBid(demoPlayer.base);
      setHighestTeamIdx(null);
      setBidHistory([]);
      return;
    }
    const nextHist = bidHistory.slice(1);
    setBidHistory(nextHist);
    setCurrentBid(nextHist[0].amount);
    const tIdx = demoTeams.findIndex((t) => t.name === nextHist[0].team);
    setHighestTeamIdx(tIdx >= 0 ? tIdx : null);
  };

  const handleSimulatedSold = () => {
    if (highestTeamIdx === null) return;
    const updated = demoTeams.map((t, idx) =>
      idx === highestTeamIdx ? { ...t, purse: t.purse - currentBid, players: t.players + 1 } : t
    );
    setDemoTeams(updated);
    setSoldMessage(`${demoPlayer.name} allocated to ${demoTeams[highestTeamIdx].name} for ${formatINR(currentBid)}`);
  };

  const scoreSimBall = (runs: number, label: string, wicket = false) => {
    setMatchRuns((r) => r + runs);
    setMatchBalls((b) => b + 1);
    if (wicket) setMatchWickets((w) => Math.min(10, w + 1));
    setRecentOverBalls((prev) => [...prev.slice(-5), label]);
    const ovStr = `${Math.floor((matchBalls + 1) / 6)}.${(matchBalls + 1) % 6}`;
    setLastCom(
      wicket
        ? `${ovStr}: WICKET! Clean strike holds out to deep mid-wicket.`
        : runs === 6
        ? `${ovStr}: MAXIMUM SIX! Clean lofted swing over long-on!`
        : runs === 4
        ? `${ovStr}: FOUR! Cracked through the covers!`
        : `${ovStr}: ${runs} run${runs === 1 ? "" : "s"} scored, batters rotate strike.`
    );
  };

  const handleResetDemo = () => {
    setDemoPlayerIdx(0);
    setDemoTeams(INITIAL_DEMO_TEAMS);
    setCurrentBid(SAMPLE_DEMO_PLAYERS[0].base);
    setHighestTeamIdx(null);
    setBidHistory([]);
    setSoldMessage(null);
    setMatchRuns(142);
    setMatchWickets(3);
    setMatchBalls(100);
    setRecentOverBalls(["1", "4", "W", "1"]);
    setLastCom("16.4: Nair to Sharma — FOUR! Driven cleanly past extra cover.");
    setMatchOverlayCue("score_bug");
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>("/public/sales-inquiry", {
        method: "POST",
        body: JSON.stringify(inquiry),
      });
      setInquiryRef(res.reference_id);
      push({ title: "Request Received", description: `Reference: ${res.reference_id}`, variant: "success" });
    } catch (err: any) {
      push({ title: "Submission Failed", description: err.message, variant: "error" });
    }
  };

  const handleSelectPlanForCart = (ed: any) => {
    if (cartEditionCode === ed.code) {
      setCartEditionCode(null);
      push({ title: "Removed from Cart", description: `${ed.name} removed from your order cart.`, variant: "info" });
      return;
    }
    const prevEd = (catalogue?.editions || []).find((e: any) => e.code === cartEditionCode);
    setCartEditionCode(ed.code);
    if (ed.monthly_price_inr <= 0 && ed.annual_price_inr > 0) {
      setCheckoutCycle("annual");
    }
    if (prevEd) {
      push({
        title: "Plan Replaced in Cart",
        description: `Replaced ${prevEd.name} with ${ed.name} (max 1 base edition per order).`,
        variant: "info",
      });
    } else {
      push({ title: "Added to Cart", description: `${ed.name} added. Review your cart below to proceed.`, variant: "success" });
    }
  };

  const handleToggleAddonInCart = (ad: any) => {
    const attempt = evaluateAddonToggle({
      addon: ad,
      editions: catalogue?.editions || [],
      addons: catalogue?.addons || [],
      features: catalogue?.features || [],
      cartEditionCode,
      cartAddonCodes,
      requireEdition: true,
    });
    if (attempt.notice) {
      push(attempt.notice);
    }
    if (attempt.accepted) {
      setCartAddonCodes(attempt.nextAddonCodes);
    }
  };

  const startOnlineCheckout = async (provider: "razorpay" | "stripe") => {
    if (!smartCart.canCheckout || !cartEditionCode) return;
    if (!checkoutBuyer.full_name.trim() || !checkoutBuyer.email.trim() || !checkoutBuyer.organisation_name.trim()) {
      push({ title: "Billing Details Required", description: "Please enter your Name, Email, and Organisation Name.", variant: "error" });
      return;
    }
    const orderTitle = [
      smartCart.edition?.name,
      ...smartCart.addonItems.map((a) => a.addon.name),
    ]
      .filter(Boolean)
      .join(" + ");
    setCheckoutBusy(true);
    try {
      const order = await apiFetch<any>("/payments/public/cart/checkout/create", {
        method: "POST",
        body: JSON.stringify({
          buyer_name: checkoutBuyer.full_name.trim(),
          buyer_email: checkoutBuyer.email.trim(),
          organisation_name: checkoutBuyer.organisation_name.trim(),
          org_type: checkoutBuyer.organisation_type || "local_organiser",
          edition_code: cartEditionCode,
          addon_codes: cartAddonCodes,
          billing_cycle: checkoutCycle,
          provider,
        }),
      });
      if (provider === "stripe" && order.checkout_url) {
        window.location.href = order.checkout_url;
        return;
      }
      if (provider === "razorpay") {
        await openRazorpayCheckout({
          keyId: order.razorpay_key_id,
          orderId: order.razorpay_order_id,
          amountPaise: order.amount_paise,
          description: `${orderTitle} (${checkoutCycle})`,
          prefillName: checkoutBuyer.full_name,
          prefillEmail: checkoutBuyer.email,
          onSuccess: async (rzpPayload) => {
            const verified = await apiFetch<any>("/payments/checkout/verify", {
              method: "POST",
              body: JSON.stringify({
                transaction_uid: order.transaction_uid,
                provider: "razorpay",
                ...rzpPayload,
              }),
            });
            setProvisionedReceipt(verified);
            setCheckoutOpen(false);
            setCartEditionCode(null);
            setCartAddonCodes([]);
            push({ title: "Payment Verified & Org Activated!", variant: "success" });
          },
          onError: (msg) => push({ title: "Checkout Notice", description: msg, variant: "info" }),
        });
      }
    } catch (err: any) {
      push({ title: "Checkout Failed", description: err.message, variant: "error" });
    } finally {
      setCheckoutBusy(false);
    }
  };

  const editions = catalogue?.editions || [];
  const addons = catalogue?.addons || [];
  const oversDisplay = `${Math.floor(matchBalls / 6)}.${matchBalls % 6}`;
  const crrDisplay = (matchRuns / Math.max(0.16, matchBalls / 6)).toFixed(2);
  const runsNeeded = Math.max(0, targetScore - matchRuns);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-10 pb-12">
      {/* 1. HERO */}
      <section className="pt-3">
        <Card className="p-6 sm:p-10 space-y-5">
          <Badge variant="live">CricPulse — Cricket Tournament Management Platform</Badge>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-theme-primary leading-tight">
            Everything Your Cricket Tournament Needs.
          </h1>
          <p className="max-w-2xl text-sm sm:text-base text-theme-secondary">
            One dependable operating system for village tournaments, school leagues, district associations, and broadcast-grade
            championships. Enable Bidding, Live Match Scoring, or Adaptive Broadcast Studio independently — pay only for what you use.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <a href="#interactive-demo"><Button variant="primary" size="lg">Try Live Interactive Demo</Button></a>
            <a href="#pricing"><Button variant="gold" size="lg">Compare Packages</Button></a>
            <a href="#contact-sales"><Button variant="outline" size="lg">Request Walkthrough</Button></a>
          </div>
        </Card>
      </section>

      {/* 2. WHO IS CRICPULSE FOR */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-theme-primary">Built for Every Level of Cricket</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { title: "Village Clubs & Local Cups", desc: "Start in Simple Mode with 5-minute setup, QR player trials, and offline LAN support." },
            { title: "Schools, Colleges & Academies", desc: "Track player rosters, run selection auctions or round-robin fixtures cleanly." },
            { title: "District & State Associations", desc: "Enforce squad rules, multiple tournaments, points tables, and verified ball-by-ball scorecards." },
            { title: "Commercial Franchise Leagues", desc: "Real-time multi-bidder rooms, tiered increments, sponsor slots, and tournament finance ledgers." },
            { title: "Sports Broadcast Producers", desc: "Adaptive indoor auction stage & outdoor ground camera compositors plus 16:9 transparent OBS overlays." },
            { title: "Federations & Multi-Org Bodies", desc: "Centralised governance, usage quotas, custom contracts, and configuration snapshots." },
          ].map((item) => (
            <Card key={item.title} className="p-4 space-y-1.5">
              <div className="font-semibold text-sm text-theme-primary">{item.title}</div>
              <p className="text-xs text-theme-muted">{item.desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* 3. THREE INDEPENDENT MODULES */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-theme-primary">Three Independent Capabilities. Zero Bloat.</h2>
        <div className="grid md:grid-cols-3 gap-4">
          <Card className="p-5 space-y-2 border-amber-500/30">
            <Gavel className="h-6 w-6 text-amber-500" />
            <h3 className="font-display text-lg font-bold text-theme-primary">Module A: Bidding</h3>
            <p className="text-xs text-theme-secondary">
              Expiring QR player registration, desk-verified teams with activation bidder passes, atomic purse validation, undo, and audit trails. Works standalone without Match Management.
            </p>
          </Card>
          <Card className="p-5 space-y-2 border-rose-500/30">
            <Radio className="h-6 w-6 text-rose-500" />
            <h3 className="font-display text-lg font-bold text-theme-primary">Module B: Broadcasting</h3>
            <p className="text-xs text-theme-secondary">
              Context-adaptive studio connecting to Auctions (indoor stage overlays), Matches (pitch-safe score bug, stingers, between-overs cards), or both, plus OBS browser sources.
            </p>
          </Card>
          <Card className="p-5 space-y-2 border-emerald-500/30">
            <Trophy className="h-6 w-6 text-emerald-500" />
            <h3 className="font-display text-lg font-bold text-theme-primary">Module C: Match Management</h3>
            <p className="text-xs text-theme-secondary">
              Fixtures, toss, ball-by-ball live scorer, auto commentary, NRR points table, and clean playing squads — with zero auction prices cluttering scorecards.
            </p>
          </Card>
        </div>
      </section>

      {/* 4. COMPREHENSIVE INTERACTIVE SANDBOX SIMULATOR */}
      <section id="interactive-demo" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-theme-primary">Interactive Sandbox Demo</h2>
            <p className="text-xs text-sky-600 dark:text-sky-400 font-semibold">
              SIMULATED SANDBOX DATA — Changes here run strictly in your browser session and never affect customer data.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={handleResetDemo}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset Demo Data
          </Button>
        </div>

        <Card className="p-5 space-y-5">
          <div className="flex flex-wrap gap-2 border-b border-[var(--border-color)] pb-3">
            <Button size="sm" variant={demoTab === "auction" ? "primary" : "outline"} onClick={() => setDemoTab("auction")}>
              <Gavel className="h-3.5 w-3.5" /> 1. Auction &amp; Purse
            </Button>
            <Button size="sm" variant={demoTab === "qr_desk" ? "primary" : "outline"} onClick={() => setDemoTab("qr_desk")}>
              <QrCode className="h-3.5 w-3.5" /> 2. Player QR &amp; Desk Approval
            </Button>
            <Button size="sm" variant={demoTab === "match" ? "success" : "outline"} onClick={() => setDemoTab("match")}>
              <Trophy className="h-3.5 w-3.5" /> 3. Live Match Scorer
            </Button>
            <Button size="sm" variant={demoTab === "broadcast" ? "purple" : "outline"} onClick={() => setDemoTab("broadcast")}>
              <MonitorPlay className="h-3.5 w-3.5" /> 4. Adaptive Broadcast Overlays
            </Button>
            <Button size="sm" variant={demoTab === "modes" ? "gold" : "outline"} onClick={() => setDemoTab("modes")}>
              <Sliders className="h-3.5 w-3.5" /> 5. Simple vs Pro Mode
            </Button>
          </div>

          {demoTab === "auction" && (
            <div className="grid lg:grid-cols-12 gap-5">
              <div className="lg:col-span-6 surface-inset rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Badge variant="live">Simulated Lot #{demoPlayer.id}</Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const next = (demoPlayerIdx + 1) % SAMPLE_DEMO_PLAYERS.length;
                      setDemoPlayerIdx(next);
                      setCurrentBid(SAMPLE_DEMO_PLAYERS[next].base);
                      setHighestTeamIdx(null);
                      setBidHistory([]);
                      setSoldMessage(null);
                    }}
                  >
                    Next Sample Player
                  </Button>
                </div>
                <div className="font-display text-2xl font-bold text-theme-primary">{demoPlayer.name}</div>
                <div className="text-xs text-sky-600 dark:text-sky-400">{demoPlayer.role} · {demoPlayer.rating}</div>
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-theme-muted">{highestTeamIdx !== null ? "Simulated Bid" : "Base Price"}</div>
                    <div className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">{formatINR(currentBid)}</div>
                  </div>
                  <div className="text-right text-xs text-theme-primary font-medium">
                    {highestTeamIdx !== null ? `Holding: ${demoTeams[highestTeamIdx].name}` : "Open for bidding"}
                  </div>
                </div>
                {soldMessage && (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 p-2.5 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                    {soldMessage}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="gold" disabled={highestTeamIdx === null} onClick={handleSimulatedSold}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Simulate Hammer Sold
                  </Button>
                  <Button size="sm" variant="outline" disabled={bidHistory.length === 0} onClick={handleUndoBid}>
                    <Undo2 className="h-3.5 w-3.5" /> Undo Last Bid
                  </Button>
                </div>
              </div>

              <div className="lg:col-span-6 space-y-2.5">
                {demoTeams.map((t, idx) => (
                  <div key={t.id} className="surface-inset rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-theme-primary">{t.name} ({t.short})</div>
                      <div className="font-mono text-emerald-600 dark:text-emerald-400">
                        Remaining Purse: {formatINR(t.purse, true)} · {t.players} players
                      </div>
                    </div>
                    <Button size="sm" variant="primary" onClick={() => handleSimulatedBid(idx)}>
                      + Bid {formatINR(highestTeamIdx === null ? demoPlayer.base : currentBid + 50000, true)}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {demoTab === "qr_desk" && (
            <div className="grid lg:grid-cols-12 gap-5 text-xs">
              <div className="lg:col-span-5 surface-inset rounded-xl p-4 space-y-3">
                <div className="font-semibold text-sm text-theme-primary">Mobile QR Scan Simulator</div>
                <p className="text-theme-muted">
                  Players scan a tournament QR link on their phone and enter `Pending Review`. Never enters the auction pool until approved by the desk.
                </p>
                <Input placeholder="Player Name" value={qrName} onChange={(e) => setQrName(e.target.value)} />
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    if (!qrName.trim()) return;
                    setQrQueue((q) => [{ id: Date.now(), name: qrName.trim(), role: "Batsman", status: "pending" }, ...q]);
                    setQrName("");
                  }}
                >
                  Simulate Player QR Submit
                </Button>
              </div>
              <div className="lg:col-span-7 space-y-2">
                <div className="font-semibold text-sm text-theme-primary">Operator Registration Desk Queue</div>
                {qrQueue.map((p) => (
                  <div key={p.id} className="surface-inset rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-theme-primary">{p.name} · <span className="text-theme-muted">{p.role}</span></div>
                      {p.dup && <div className="text-amber-600 dark:text-amber-400">Duplicate Check: {p.dup}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={p.status === "approved" ? "sold" : "default"}>{p.status}</Badge>
                      {p.status !== "approved" && (
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() =>
                            setQrQueue((list) => list.map((item) => (item.id === p.id ? { ...item, status: "approved" } : item)))
                          }
                        >
                          Approve to Pool
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {demoTab === "match" && (
            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <div className="surface-inset rounded-xl p-4 space-y-3">
                <Badge variant="sold">Live Scorer Console Simulator · Innings 2</Badge>
                <div className="font-display text-2xl font-bold text-theme-primary">
                  Gramin United {matchRuns}/{matchWickets} <span className="text-base text-theme-muted">({oversDisplay} ov)</span>
                </div>
                <div className="text-theme-secondary">
                  Target: <strong>{targetScore}</strong> · {runsNeeded > 0 ? `Need ${runsNeeded} runs` : "Target Reached!"} · CRR <strong>{crrDisplay}</strong>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {recentOverBalls.map((b, i) => (
                    <span
                      key={i}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full font-mono font-bold ${
                        b === "W"
                          ? "bg-rose-600 text-white"
                          : b === "4" || b === "6"
                          ? "bg-amber-500 text-slate-950"
                          : "bg-sky-500/15 text-theme-primary border border-[var(--border-color)]"
                      }`}
                    >
                      {b}
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-color)]">
                  <Button size="sm" variant="outline" onClick={() => scoreSimBall(0, "•")}>Dot</Button>
                  <Button size="sm" variant="outline" onClick={() => scoreSimBall(1, "1")}>1 Run</Button>
                  <Button size="sm" variant="primary" onClick={() => scoreSimBall(4, "4")}>FOUR</Button>
                  <Button size="sm" variant="gold" onClick={() => scoreSimBall(6, "6")}>SIX</Button>
                  <Button size="sm" variant="danger" onClick={() => scoreSimBall(0, "W", true)}>WICKET</Button>
                </div>
              </div>
              <div className="surface-inset rounded-xl p-4 space-y-2">
                <div className="font-semibold text-theme-primary">Auto-Generated Commentary &amp; Separation</div>
                <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 font-medium text-theme-primary">
                  {lastCom}
                </div>
                <p className="text-theme-muted pt-1">
                  Notice: Players appear here solely with batting/bowling figures — player auction prices and team purses never clutter live match views.
                </p>
              </div>
            </div>
          )}

          {demoTab === "broadcast" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant={broadcastDemoMode === "match" ? "success" : "outline"} onClick={() => setBroadcastDemoMode("match")}>
                    Match Ground OB Overlays
                  </Button>
                  <Button size="sm" variant={broadcastDemoMode === "auction" ? "primary" : "outline"} onClick={() => setBroadcastDemoMode("auction")}>
                    Auction Hall Overlays
                  </Button>
                </div>
                {broadcastDemoMode === "match" && (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant={matchOverlayCue === "score_bug" ? "primary" : "outline"} onClick={() => setMatchOverlayCue("score_bug")}>Score Bug (Play)</Button>
                    <Button size="sm" variant={matchOverlayCue === "stinger_four" ? "gold" : "outline"} onClick={() => setMatchOverlayCue("stinger_four")}>4 / Wicket Stinger</Button>
                    <Button size="sm" variant={matchOverlayCue === "between_overs" ? "purple" : "outline"} onClick={() => setMatchOverlayCue("between_overs")}>Between-Overs Graphic</Button>
                    <Button size="sm" variant={matchOverlayCue === "clean_feed" ? "outline" : "ghost"} onClick={() => setMatchOverlayCue("clean_feed")}>Clean Feed</Button>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-700 bg-[#0b111d] p-5 text-white space-y-4 min-h-[160px] flex flex-col justify-between">
                <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="rounded bg-rose-600 px-2.5 py-0.5 font-semibold">
                    {broadcastDemoMode === "auction" ? "AUCTION STUDIO · INDOOR STAGE" : "GROUND OB · OUTDOOR HIGH-CONTRAST"}
                  </span>
                  <span className="font-mono text-sky-400">
                    {broadcastDemoMode === "match" ? `ACTIVE SCENE: ${matchOverlayCue.replace(/_/g, " ").toUpperCase()}` : "AUCTION BID FLOOR"}
                  </span>
                </div>

                {broadcastDemoMode === "auction" ? (
                  <div className="rounded-lg bg-slate-900 border-t-4 border-sky-400 p-4 flex flex-wrap justify-between items-center gap-3">
                    <div>
                      <div className="text-xs font-mono text-sky-400">LOT #01 · BATSMAN · MARQUEE</div>
                      <div className="font-display text-2xl font-bold">{demoPlayer.name}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-amber-300">CURRENT BID</div>
                      <div className="font-mono text-2xl font-bold text-amber-400">{formatINR(currentBid)}</div>
                    </div>
                  </div>
                ) : matchOverlayCue === "clean_feed" ? (
                  <div className="py-6 text-center text-xs text-slate-400 font-mono">
                    [ CLEAN CAMERA FEED — ZERO GRAPHICS DURING ACTION REPLAY ]
                  </div>
                ) : matchOverlayCue === "stinger_four" ? (
                  <div className="rounded-lg bg-amber-500 text-slate-950 p-4 text-center">
                    <div className="font-display text-3xl font-bold">BOUNDARY FOUR!</div>
                    <div className="text-xs font-semibold">SHARMA CRACKS IT THROUGH EXTRA COVER · +4 RUNS</div>
                  </div>
                ) : matchOverlayCue === "between_overs" ? (
                  <div className="rounded-lg bg-slate-900 border-t-4 border-indigo-400 p-4 grid sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <div className="text-indigo-300 font-semibold">END OF OVER SUMMARY (PLAYS BETWEEN OVERS ONLY)</div>
                      <div className="text-lg font-bold mt-1">GU {matchRuns}/{matchWickets} ({oversDisplay})</div>
                    </div>
                    <div>
                      <div className="text-slate-400">PARTNERSHIP</div>
                      <div className="font-mono text-base font-bold">48* (26 balls)</div>
                    </div>
                    <div>
                      <div className="text-slate-400">CHASE EQUATION</div>
                      <div className="font-mono text-base font-bold text-emerald-400">Need {runsNeeded} runs</div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-slate-950/95 border-t-4 border-emerald-400 px-4 py-3 flex flex-wrap justify-between items-center gap-3">
                    <div>
                      <div className="font-mono text-emerald-400 font-bold text-sm">
                        GU {matchRuns}/{matchWickets} ({oversDisplay} ov) · CRR {crrDisplay} · Target {targetScore}
                      </div>
                      <div className="text-xs text-slate-200 mt-0.5">
                        Sharma 64*(39) · Verma 28(19) | Bowl: Nair 2/24 · Last Balls: {recentOverBalls.join(" · ")}
                      </div>
                    </div>
                    <span className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold">COMPACT PLAY BUG</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {demoTab === "modes" && (
            <div className="space-y-4 text-xs">
              <div className="flex gap-2">
                <Button size="sm" variant={modePreview === "simple" ? "success" : "outline"} onClick={() => setModePreview("simple")}>Simple Mode (Village / Club)</Button>
                <Button size="sm" variant={modePreview === "professional" ? "primary" : "outline"} onClick={() => setModePreview("professional")}>Professional Mode (League / Pro)</Button>
              </div>
              <div className="surface-inset rounded-xl p-4 space-y-2">
                <div className="font-bold text-sm text-theme-primary">
                  {modePreview === "simple" ? "Visible Navigation in Simple Mode" : "Visible Navigation in Professional Mode"}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(modePreview === "simple"
                    ? ["Overview", "Bidding", "Matches", "Setup"]
                    : ["Live Hub", "Bidding Studio + QR + Pass Desk", "Match Centre + Analytics", "Broadcast Studio + OBS", "Sponsors & Finance", "Configuration Snapshots"]
                  ).map((nav) => (
                    <span key={nav} className="rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1 font-medium text-theme-primary">
                      {nav}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Card>
      </section>

      {/* 5. EDITIONS, PRICING & TRIAL CONTROL (DYNAMIC FROM SELLER PORTAL) */}
      <section id="pricing" className="space-y-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-theme-primary">Packages &amp; Independent Add-ons</h2>
          <p className="text-xs text-theme-muted">
            Loaded directly from the Seller Control Centre catalogue. Every edition price tag and trial policy is configured dynamically by the platform owner.
          </p>
        </div>

        {isLoading ? (
          <div className="text-xs text-theme-muted">Loading live pricing catalogue...</div>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {editions.map((ed: any) => (
                <Card key={ed.code} className="p-5 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <div className="font-display text-lg font-bold text-theme-primary">{ed.name}</div>
                    <div className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
                      {ed.price_tag_label ? ed.price_tag_label : (
                        <>
                          {formatINR(ed.monthly_price_inr)}
                          <span className="text-xs font-normal text-theme-muted">/mo</span>
                        </>
                      )}
                    </div>
                    {ed.annual_price_inr > 0 && (
                      <div className="text-xs text-theme-muted">{formatINR(ed.annual_price_inr)} / year</div>
                    )}
                    {ed.trial_enabled && ed.trial_days > 0 && (
                      <div className="rounded-md border border-sky-500/30 bg-sky-500/10 p-2 text-xs text-sky-700 dark:text-sky-300">
                        <strong>{ed.trial_days}-day trial available:</strong> {ed.trial_claim_note || "Request below to provision trial access."}
                      </div>
                    )}
                    <p className="text-xs text-theme-secondary">{ed.customer_description || ed.description}</p>
                    <div className="text-xs text-theme-muted pt-1">
                      Up to {ed.limits?.max_active_tournaments ?? 1} tournament(s) · {ed.limits?.max_teams_per_tournament ?? 8} teams · {ed.limits?.max_players_per_tournament ?? 120} players
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1">
                      {(ed.feature_keys || []).slice(0, 5).map((fk: string) => (
                        <span key={fk} className="rounded bg-sky-500/10 px-1.5 py-0.5 font-mono text-[11px] text-sky-600 dark:text-sky-400">{fk}</span>
                      ))}
                      {(ed.feature_keys || []).length > 5 && (
                        <span className="text-xs text-theme-muted">+{ed.feature_keys.length - 5} more</span>
                      )}
                    </div>
                    <div className="space-y-2">
                      <a
                        href="#contact-sales"
                        onClick={() => setInquiry((prev) => ({ ...prev, interested_package: ed.code }))}
                        className="block"
                      >
                        <Button size="sm" variant="outline" className="w-full">
                          {ed.trial_enabled && ed.trial_days > 0 ? `Request ${ed.trial_days}d Trial / Quote` : "Select Package"}
                        </Button>
                      </a>
                      {paymentCfg?.any_gateway_enabled && (ed.monthly_price_inr > 0 || ed.annual_price_inr > 0) && (
                        <Button
                          size="sm"
                          variant={cartEditionCode === ed.code ? "primary" : "gold"}
                          className="w-full"
                          onClick={() => handleSelectPlanForCart(ed)}
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />{" "}
                          {cartEditionCode === ed.code ? "In Cart (Remove)" : "Add Plan to Cart"}
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>

            {addons.length > 0 && (
              <Card className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-theme-primary">Independent Purchasable Add-ons</h3>
                  <span className="text-[11px] text-theme-muted">
                    Select a base plan above, then stack compatible add-ons (overlapping features are checked automatically).
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {addons.map((a: any) => {
                    const inCart = cartAddonCodes.includes(a.code);
                    const price = a.billing_type === "one_time"
                      ? (a.one_time_price_inr ?? a.monthly_price_inr)
                      : (checkoutCycle === "annual" ? a.annual_price_inr : a.monthly_price_inr);
                    return (
                      <div
                        key={a.code}
                        className={`surface-inset rounded-lg p-3 text-xs space-y-2 border ${
                          inCart ? "border-indigo-500 ring-1 ring-indigo-500/40" : "border-transparent"
                        }`}
                      >
                        <div className="flex justify-between font-bold text-theme-primary gap-2">
                          <span>{a.name}</span>
                          <span className="font-mono text-indigo-600 dark:text-indigo-400 shrink-0">
                            {formatINR(price)}{a.billing_type === "one_time" ? " once" : checkoutCycle === "annual" ? "/yr" : "/mo"}
                          </span>
                        </div>
                        <div className="text-theme-muted">{a.description}</div>
                        {paymentCfg?.any_gateway_enabled && price > 0 && (
                          <Button
                            size="sm"
                            variant={inCart ? "primary" : "outline"}
                            className="w-full"
                            onClick={() => handleToggleAddonInCart(a)}
                          >
                            <Plus className="h-3.5 w-3.5" /> {inCart ? "In Cart (Remove)" : "Add Add-on to Cart"}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}

            {/* PACKAGE CART BAR BEFORE CHECKOUT */}
            {paymentCfg?.any_gateway_enabled && !smartCart.isEmpty && (
              <Card glow className="p-5 space-y-4 border-amber-500/40">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-display text-lg font-bold text-theme-primary">
                      <ShoppingCart className="h-4 w-4 text-amber-500" /> Your Subscription Cart
                    </div>
                    <p className="text-xs text-theme-muted">
                      Review your selected plan, add-on stack, and overlap checks before proceeding to payment.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={checkoutCycle === "monthly" ? "primary" : "outline"}
                      onClick={() => setCheckoutCycle("monthly")}
                    >
                      Monthly
                    </Button>
                    <Button
                      size="sm"
                      variant={checkoutCycle === "annual" ? "primary" : "outline"}
                      onClick={() => setCheckoutCycle("annual")}
                    >
                      Annual
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setCartEditionCode(null);
                        setCartAddonCodes([]);
                      }}
                    >
                      Clear
                    </Button>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  {smartCart.edition && (
                    <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                      <span className="font-semibold text-theme-primary">
                        Base Plan: {smartCart.edition.name} ({checkoutCycle})
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-amber-500">{formatINR(smartCart.editionPriceInr)}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${smartCart.edition.name}`}
                          onClick={() => setCartEditionCode(null)}
                          className="rounded p-1 text-theme-muted hover:text-rose-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {smartCart.addonItems.map((item) => (
                    <div
                      key={item.addon.code}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 ${
                        item.isRedundant || item.missingDependencies.length > 0
                          ? "border-rose-500/40 bg-rose-500/10"
                          : "border-[var(--border-color)] bg-[var(--bg-surface-2)]"
                      }`}
                    >
                      <div>
                        <span className="font-semibold text-theme-primary">
                          Add-On: {item.addon.name} ({item.effectiveCycle})
                        </span>
                        {item.overlappingFeatures.length > 0 && !item.isRedundant && (
                          <div className="text-[11px] text-amber-500 mt-0.5">
                            Overlap notice: {item.overlappingFeatures.join(", ")} already included; adds {item.newFeatures.join(", ")}.
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-indigo-400">{formatINR(item.priceInr)}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${item.addon.name}`}
                          onClick={() => setCartAddonCodes((prev) => prev.filter((c) => c !== item.addon.code))}
                          className="rounded p-1 text-theme-muted hover:text-rose-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {smartCart.warnings.map((w, idx) => (
                  <div key={idx} className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-600 dark:text-amber-300">
                    {w}
                  </div>
                ))}
                {smartCart.blockers.map((b, idx) => (
                  <div key={idx} className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-500">
                    {b}
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-color)] pt-3">
                  <div>
                    <div className="text-[11px] uppercase text-theme-muted">Total Cart Due</div>
                    <div className="font-mono text-xl font-bold text-amber-500">{formatINR(smartCart.totalInr)}</div>
                  </div>
                  <Button
                    variant="gold"
                    disabled={!smartCart.canCheckout}
                    onClick={() => setCheckoutOpen(true)}
                  >
                    <CreditCard className="h-4 w-4" /> Proceed to Pay
                  </Button>
                </div>
              </Card>
            )}
          </>
        )}
      </section>

      {/* 6. FAQ */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-theme-primary">Frequently Asked Questions</h2>
        <div className="grid md:grid-cols-2 gap-4">
          {FAQS.map((f) => (
            <Card key={f.q} className="p-4 space-y-1.5">
              <div className="font-bold text-sm text-theme-primary">{f.q}</div>
              <p className="text-xs text-theme-secondary">{f.a}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* 7. DEDICATED SALES ENQUIRY / TRIAL / QUOTATION SECTION (INDEPENDENT OF CHECKOUT) */}
      <section id="contact-sales" className="space-y-4">
        {provisionedReceipt && (
          <Card className="p-5 border-emerald-500/40 bg-emerald-500/15 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
            <div className="font-bold text-sm">Workspace Activated — {provisionedReceipt.created_org_name || provisionedReceipt.item_name}</div>
            <div>
              Transaction: <strong className="font-mono">{provisionedReceipt.transaction_uid}</strong> · Username:{" "}
              <code className="font-mono">{provisionedReceipt.created_org_admin_username || "Check email"}</code>
            </div>
            <div>We have emailed your password setup link to {provisionedReceipt.buyer_email}.</div>
          </Card>
        )}

        <Card className="p-6 space-y-4">
          <h2 className="font-display text-xl font-bold text-theme-primary">Request Trial, Demo Walkthrough, or Custom Quotation</h2>
          {inquiryRef ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-3">
              <div>
                Thank you! Your inquiry reference is <strong className="font-mono">{inquiryRef}</strong>. Our onboarding desk will provision your requested trial or share a custom quotation shortly.
              </div>
              <Button size="sm" variant="outline" onClick={() => setInquiryRef(null)}>
                Send Another Enquiry
              </Button>
            </div>
          ) : (
            <form onSubmit={handleInquirySubmit} className="grid sm:grid-cols-2 gap-3">
              <Input placeholder="Full Name" value={inquiry.full_name} onChange={(e) => setInquiry({ ...inquiry, full_name: e.target.value })} required />
              <Input type="email" placeholder="Work or Club Email" value={inquiry.email} onChange={(e) => setInquiry({ ...inquiry, email: e.target.value })} required />
              <Input placeholder="Organisation / Club / Association Name" value={inquiry.organisation_name} onChange={(e) => setInquiry({ ...inquiry, organisation_name: e.target.value })} required />
              <Select value={inquiry.interested_package} onChange={(e) => setInquiry({ ...inquiry, interested_package: e.target.value })}>
                <option value="">Select Interested Package...</option>
                {editions.map((ed: any) => (
                  <option key={ed.code} value={ed.code}>{ed.name}</option>
                ))}
              </Select>
              <Input className="sm:col-span-2" placeholder="Tournament details, requested trial duration, or custom module needs..." value={inquiry.notes} onChange={(e) => setInquiry({ ...inquiry, notes: e.target.value })} />
              <div className="sm:col-span-2">
                <Button type="submit" variant="outline">Submit Enquiry / Request Quote</Button>
              </div>
            </form>
          )}
        </Card>
      </section>

      {/* STANDALONE CART CHECKOUT MODAL */}
      {checkoutOpen && !smartCart.isEmpty && paymentCfg?.any_gateway_enabled && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
        >
          <Card className="w-full max-w-lg p-6 space-y-5 shadow-2xl border-amber-500/40 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                  <CreditCard className="h-3.5 w-3.5" /> Complete Your Order
                </div>
                <h2 id="checkout-modal-title" className="font-display text-xl font-bold text-theme-primary mt-0.5">
                  {smartCart.edition?.name || "Subscription Cart"}
                  {smartCart.addonItems.length > 0 ? ` + ${smartCart.addonItems.length} Add-On${smartCart.addonItems.length > 1 ? "s" : ""}` : ""}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close checkout"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-lg p-1.5 text-theme-muted hover:bg-slate-500/15 hover:text-theme-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] p-3 text-xs space-y-1.5">
              {smartCart.edition && (
                <div className="flex justify-between font-semibold text-theme-primary">
                  <span>{smartCart.edition.name} ({checkoutCycle})</span>
                  <span className="font-mono">{formatINR(smartCart.editionPriceInr)}</span>
                </div>
              )}
              {smartCart.addonItems.map((it) => (
                <div key={it.addon.code} className="flex justify-between text-theme-secondary">
                  <span>+ {it.addon.name} ({it.effectiveCycle})</span>
                  <span className="font-mono">{formatINR(it.priceInr)}</span>
                </div>
              ))}
            </div>

            {smartCart.edition && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] p-3 text-xs">
                <span className="font-semibold text-theme-secondary">Billing Cycle</span>
                <div className="flex gap-2">
                  {smartCart.edition.monthly_price_inr > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant={checkoutCycle === "monthly" ? "primary" : "outline"}
                      onClick={() => setCheckoutCycle("monthly")}
                    >
                      Monthly ({formatINR(smartCart.edition.monthly_price_inr)})
                    </Button>
                  )}
                  {smartCart.edition.annual_price_inr > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant={checkoutCycle === "annual" ? "primary" : "outline"}
                      onClick={() => setCheckoutCycle("annual")}
                    >
                      Annual ({formatINR(smartCart.edition.annual_price_inr)})
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-theme-secondary mb-1">Admin Full Name</label>
                <Input
                  placeholder="Your Full Name"
                  value={checkoutBuyer.full_name}
                  onChange={(e) => setCheckoutBuyer({ ...checkoutBuyer, full_name: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-theme-secondary mb-1">Admin / Receipt Email</label>
                <Input
                  type="email"
                  placeholder="admin@club.in"
                  value={checkoutBuyer.email}
                  onChange={(e) => setCheckoutBuyer({ ...checkoutBuyer, email: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-theme-secondary mb-1">Organisation / Club Name</label>
                <Input
                  placeholder="Organisation Name"
                  value={checkoutBuyer.organisation_name}
                  onChange={(e) => setCheckoutBuyer({ ...checkoutBuyer, organisation_name: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-theme-secondary mb-1">Organisation Type</label>
                <Select
                  value={checkoutBuyer.organisation_type}
                  onChange={(e) => setCheckoutBuyer({ ...checkoutBuyer, organisation_type: e.target.value })}
                >
                  <option value="village_club">Village Cricket Club</option>
                  <option value="local_organiser">Local Tournament Organiser</option>
                  <option value="school_college">School / College</option>
                  <option value="academy">Cricket Academy</option>
                  <option value="district_association">District Association</option>
                  <option value="commercial_league">Commercial / Pro League</option>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-color)] pt-4">
              <div>
                <div className="text-[11px] uppercase text-theme-muted">Total Due Today</div>
                <div className="font-mono text-xl font-bold text-amber-500">
                  {formatINR(smartCart.totalInr)}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {paymentCfg.razorpay_enabled && (
                  <Button type="button" variant="gold" disabled={!smartCart.canCheckout || checkoutBusy} onClick={() => startOnlineCheckout("razorpay")}>
                    {checkoutBusy ? "Preparing..." : "Pay via Razorpay"}
                  </Button>
                )}
                {paymentCfg.stripe_enabled && (
                  <Button type="button" variant="primary" disabled={!smartCart.canCheckout || checkoutBusy} onClick={() => startOnlineCheckout("stripe")}>
                    {checkoutBusy ? "Redirecting..." : "Pay via Stripe"}
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
