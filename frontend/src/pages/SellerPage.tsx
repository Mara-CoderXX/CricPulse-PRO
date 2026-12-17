import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  Download,
  Gavel,
  Globe,
  Laptop,
  Mail,
  Radio,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trophy,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { useToastStore } from "@/stores/useToastStore";
import { THEME_OPTIONS, useThemeStore } from "@/stores/useThemeStore";
import { Button, Card, Input } from "@/components/ui/Primitives";
import { CountdownRing, PlayerAvatar, TeamCrest } from "@/components/BroadcastCards";
import { StadiumAtmosphere } from "@/components/StadiumAtmosphere";
import {
  BidPulseWave,
  SoldCelebrationGraphic,
  StadiumLightSweep,
} from "@/components/MotionScenes";

const DEMO_TEAMS = [
  { name: "Royal Strikers", short: "RS", color: "#F59E0B" },
  { name: "Deccan Titans", short: "DT", color: "#00D4FF" },
  { name: "Sahyadri Warriors", short: "SW", color: "#A855F7" },
];

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as any).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

export function SellerPage() {
  const { push } = useToastStore();
  const { theme, setTheme } = useThemeStore();

  // Interactive 3-USP Experience Switcher
  const [uspTab, setUspTab] = useState<"auction" | "scorer" | "studio">("auction");
  const [simBid, setSimBid] = useState(500000);
  const [simTeamIdx, setSimTeamIdx] = useState(0);
  const [simSold, setSimSold] = useState(false);

  // Interactive Mini Match Scorer Preview
  const [simRuns, setSimRuns] = useState(142);
  const [simWkts, setSimWkts] = useState(3);
  const [simBalls, setSimBalls] = useState(94);
  const [simLastBall, setSimLastBall] = useState("15.4: FOUR! Driven cleanly through extra cover!");

  const [selectedPlan, setSelectedPlan] = useState("district_pro");
  const [buyerForm, setBuyerForm] = useState({
    buyer_name: "",
    buyer_email: "",
    organization_name: "",
    device_label: "Oracle Cloud Free Tier (HTTPS)",
  });
  const [issuedLicense, setIssuedLicense] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: plans = [] } = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: () => apiFetch<any[]>("/subscriptions/plans"),
  });

  const { data: paymentConfig } = useQuery({
    queryKey: ["seller-payment-config"],
    queryFn: () => apiFetch<any>("/seller/payment-config"),
  });

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const order = await apiFetch<any>("/seller/checkout/create-order", {
        method: "POST",
        body: JSON.stringify({ plan_code: selectedPlan, ...buyerForm }),
      });

      let rzpPaymentId = `pay_sandbox_${Date.now()}`;
      let rzpSignature = "sandbox_verified";

      if (order.mode === "live") {
        const loaded = await loadRazorpayScript();
        if (!loaded) throw new Error("Unable to load Razorpay Checkout SDK");

        const paymentRes = await new Promise<any>((resolve, reject) => {
          const rzp = new (window as any).Razorpay({
            key: order.key_id,
            amount: order.amount_paise,
            currency: order.currency,
            name: "CricPulse Pro League OS",
            description: order.plan_name,
            order_id: order.order_id,
            prefill: { name: buyerForm.buyer_name, email: buyerForm.buyer_email },
            handler: (resp: any) => resolve(resp),
            modal: { ondismiss: () => reject(new Error("Payment cancelled")) },
          });
          rzp.open();
        });
        rzpPaymentId = paymentRes.razorpay_payment_id;
        rzpSignature = paymentRes.razorpay_signature;
      }

      const verified = await apiFetch<any>("/seller/checkout/verify", {
        method: "POST",
        body: JSON.stringify({
          plan_code: selectedPlan,
          ...buyerForm,
          razorpay_order_id: order.order_id,
          razorpay_payment_id: rzpPaymentId,
          razorpay_signature: rzpSignature,
        }),
      });

      if (verified.remember_token) {
        try {
          window.localStorage?.setItem("cricpulse_sub_remember", verified.remember_token);
        } catch {
          // ignore
        }
      }
      setIssuedLicense(verified);
      push({
        title: order.mode === "live" ? "Payment Verified & License Issued!" : "Sandbox Checkout Complete!",
        description: `License ${verified.license_key} ready. Receipt dispatched via ${verified.email_receipt?.mode || "email"}.`,
        variant: "gold",
      });
    } catch (err: any) {
      push({ title: "Checkout Stopped", description: err.message, variant: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const simTeam = DEMO_TEAMS[simTeamIdx];

  return (
    <div className="stadium-bg relative min-h-screen flex flex-col">
      <StadiumAtmosphere />
      {/* Standalone Commercial Storefront Header */}
      <header className="theme-header sticky top-0 z-40">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-purple-600 shadow-md">
              <Trophy className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="font-display text-xl font-bold tracking-wider text-theme-primary leading-none">
                CRICPULSE <span className="text-sky-500">LEAGUE OS</span>
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-theme-muted">
                Auction + Match Scorer + Live Broadcast Suite
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-1 rounded-lg border border-[var(--border-color)] p-1">
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  className={`rounded px-2 py-1 text-[10px] font-bold uppercase transition-colors ${
                    theme === t.id ? "bg-sky-500 text-white" : "text-theme-muted hover:text-theme-primary"
                  }`}
                >
                  {t.label.split(" ")[1] || t.label}
                </button>
              ))}
            </div>
            <a href="#usp-demo"><Button variant="outline" size="sm">Interactive USPs</Button></a>
            <a href="#pricing"><Button variant="gold" size="sm">Buy License</Button></a>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-12 px-4 py-8 sm:px-6">
        {/* Commercial Hero */}
        <Card glow className="relative overflow-hidden p-8 sm:p-12">
          <StadiumLightSweep />
          <div className="relative grid gap-8 lg:grid-cols-12 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-300">
                <Sparkles className="h-3.5 w-3.5" /> Complete Cricket League Operating System
              </div>
              <h1 className="font-display text-[clamp(2.2rem,4.3vw,3.9rem)] font-bold uppercase tracking-wide text-theme-primary leading-[1.05]">
                Run IPL Auctions, Live Match Scoring &amp;{" "}
                <span className="bg-gradient-to-r from-sky-500 via-purple-500 to-amber-500 bg-clip-text text-transparent">
                  Stream to YouTube Without OBS
                </span>
              </h1>
              <p className="text-sm sm:text-base text-theme-secondary max-w-2xl">
                Built for serious cricket leagues handling multi-lakh franchise budgets. Go from Player Registration &amp; IPL-style Auction straight into Live Ball-by-Ball Scoring, Auto-Commentary, Points Table, and Camera Broadcast Streaming from one cloud HTTPS platform.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <a href="#pricing"><Button variant="gold" size="lg"><Crown className="h-4 w-4" /> Buy Commercial License</Button></a>
                <a href="#usp-demo"><Button variant="primary" size="lg"><Activity className="h-4 w-4" /> Try Live USP Showcase</Button></a>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 gap-3">
              {[
                { icon: Radio, title: "Built-In Broadcast Studio", desc: "Webcam/Screen + IPL Overlays + YouTube/Instagram RTMP — no OBS needed." },
                { icon: Activity, title: "Match Scorer & Commentary", desc: "Ball-by-ball scoring, live commentary & auto NRR Points Table." },
                { icon: Globe, title: "Cloud HTTPS Architecture", desc: "Host once on Oracle Always-Free VM — works on Mac, Win, Android & iOS." },
                { icon: Mail, title: "Razorpay & Resend Ready", desc: "Real payment verification & automated license/approval emails." },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div key={feat.title} className="surface-inset rounded-2xl p-4 space-y-1.5">
                    <Icon className="h-6 w-6 text-sky-500" />
                    <div className="font-display text-base font-bold text-theme-primary">{feat.title}</div>
                    <p className="text-xs text-theme-muted leading-snug">{feat.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>

        {/* Interactive 3-USP Experience Showcase */}
        <section id="usp-demo" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl font-bold uppercase text-theme-primary">
                Experience All 3 Core USPs Live
              </h2>
              <p className="text-xs text-theme-muted">
                Switch tabs below to interactively test the IPL Auction Engine, Ball-by-Ball Match Scorer, and Camera Broadcast Studio
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { id: "auction", label: "1. IPL Auction Engine" },
                { id: "scorer", label: "2. Match Scorer & Commentary" },
                { id: "studio", label: "3. Camera Broadcast Studio" },
              ].map((t) => (
                <Button
                  key={t.id}
                  size="sm"
                  variant={uspTab === t.id ? "gold" : "outline"}
                  onClick={() => setUspTab(t.id as any)}
                >
                  {t.label}
                </Button>
              ))}
            </div>
          </div>

          {uspTab === "auction" && (
            <Card glow className="relative overflow-hidden p-6 sm:p-8 space-y-5">
              <StadiumLightSweep />
              <div className="relative flex flex-wrap gap-2 justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={simSold}
                  onClick={() => {
                    setSimBid((b) => b + 100000);
                    setSimTeamIdx((i) => (i + 1) % DEMO_TEAMS.length);
                  }}
                >
                  <Gavel className="h-4 w-4" /> Simulate Bid (+₹1,00,000)
                </Button>
                <Button variant="gold" size="sm" disabled={simSold} onClick={() => setSimSold(true)}>
                  <Trophy className="h-4 w-4" /> Hammer: SOLD!
                </Button>
                <Button variant="outline" size="sm" onClick={() => { setSimSold(false); setSimBid(500000); setSimTeamIdx(0); }}>
                  <RotateCcw className="h-4 w-4" /> Reset
                </Button>
              </div>

              {simSold ? (
                <SoldCelebrationGraphic
                  compact
                  playerName="Aarav Sharma"
                  playerRole="Marquee Batsman · State MVP"
                  teamName={simTeam.name}
                  teamShort={simTeam.short}
                  teamColor={simTeam.color}
                  finalPrice={simBid}
                  basePrice={500000}
                />
              ) : (
                <div className="relative grid gap-6 md:grid-cols-[auto_1fr_auto] items-center">
                  <PlayerAvatar name="Aarav Sharma" role="Batsman" size="xl" />
                  <div className="space-y-3">
                    <span className="rounded bg-amber-400 px-2 py-0.5 font-mono text-xs font-bold text-slate-950">LOT #001 · MARQUEE</span>
                    <h3 className="font-display text-4xl font-bold uppercase text-theme-primary">Aarav Sharma</h3>
                    <div className="relative flex flex-wrap items-center gap-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
                      <BidPulseWave triggerKey={simBid} />
                      <div>
                        <div className="text-[10px] font-bold uppercase text-amber-500">Current Highest Bid</div>
                        <motion.div key={simBid} initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="font-mono text-3xl font-bold text-theme-primary">
                          {formatINR(simBid)}
                        </motion.div>
                      </div>
                      <div className="ml-auto flex items-center gap-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2">
                        <TeamCrest shortName={simTeam.short} primaryColor={simTeam.color} size="sm" />
                        <div className="font-display text-base font-bold text-theme-primary">{simTeam.name}</div>
                      </div>
                    </div>
                  </div>
                  <CountdownRing remaining={18} total={30} size={110} />
                </div>
              )}
            </Card>
          )}

          {uspTab === "scorer" && (
            <Card glow className="p-6 sm:p-8 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-xs font-bold text-emerald-500">LIVE MATCH SCORER · POST-AUCTION LEAGUE OS</span>
                  <h3 className="font-display text-3xl font-bold uppercase text-theme-primary">
                    Royal Strikers vs Deccan Titans
                  </h3>
                </div>
                <div className="surface-inset scorebug-edge px-6 py-3 text-right">
                  <div className="font-mono text-3xl font-bold text-theme-primary">
                    {simRuns}/{simWkts} <span className="text-lg text-theme-muted">({Math.floor(simBalls / 6)}.{simBalls % 6} ov)</span>
                  </div>
                </div>
              </div>
              <div className="surface-inset rounded-xl p-4 text-sm text-theme-primary font-medium">{simLastBall}</div>
              <div className="flex flex-wrap gap-2">
                {[0, 1, 4, 6].map((r) => (
                  <Button
                    key={r}
                    variant={r === 6 ? "gold" : r === 4 ? "primary" : "outline"}
                    onClick={() => {
                      setSimRuns((x) => x + r);
                      setSimBalls((b) => b + 1);
                      setSimLastBall(
                        r === 6
                          ? "SIX! Hammered deep into the stands!"
                          : r === 4
                          ? "FOUR! Timed to perfection past cover!"
                          : r === 1
                          ? "Quick single, good running between the wickets."
                          : "Dot ball — sharp seam movement!"
                      );
                    }}
                  >
                    Score +{r}
                  </Button>
                ))}
                <Button
                  variant="danger"
                  onClick={() => {
                    setSimWkts((w) => Math.min(10, w + 1));
                    setSimBalls((b) => b + 1);
                    setSimLastBall("WICKET! Timber! Middle stump knocked back!");
                  }}
                >
                  Record Wicket
                </Button>
              </div>
            </Card>
          )}

          {uspTab === "studio" && (
            <Card glow className="p-6 sm:p-8 grid gap-6 lg:grid-cols-2 items-center">
              <div className="space-y-3">
                <span className="rounded bg-rose-500/20 px-2.5 py-1 text-xs font-bold uppercase text-rose-500">Zero-OBS Live Studio</span>
                <h3 className="font-display text-3xl font-bold uppercase text-theme-primary">
                  Direct Camera + Overlay Compositor + YouTube/IG RTMP
                </h3>
                <p className="text-sm text-theme-secondary">
                  Auctioneers connect any webcam or capture card right inside the browser. CricPulse composites the 16:9 IPL bidding lower-third, SOLD banners, and countdown timer directly onto the video feed — ready to record locally or stream live to YouTube Live and Instagram Live Producer.
                </p>
              </div>
              <div className="rounded-2xl border-2 border-sky-500/40 bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-5 text-white space-y-6">
                <div className="flex justify-between text-xs font-mono">
                  <span className="bg-rose-600 px-2 py-0.5 rounded font-bold">● LIVE STUDIO</span>
                  <span className="text-amber-300">1280×720 HD · 4500 kbps</span>
                </div>
                <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-700 rounded-xl">
                  [ Live Camera / Screen Feed Layer ]
                </div>
                <div className="rounded-xl border border-cyan-400/50 bg-slate-950/90 p-3 flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-mono text-cyan-400">LOT #001 · BATSMAN</div>
                    <div className="font-display text-xl font-bold">AARAV SHARMA</div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-[10px] text-amber-300">CURRENT BID</div>
                    <div className="text-lg font-bold text-amber-300">₹12,50,000</div>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </section>

        {/* Recommended Architecture Section */}
        <Card className="p-6 sm:p-8 grid gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-display text-xl font-bold uppercase text-emerald-500">
              <Globe className="h-5 w-5" /> Recommended Architecture: Cloud SaaS on Oracle Free Tier
            </div>
            <p className="text-xs leading-relaxed text-theme-secondary">
              Instead of asking tournament organizers to install Python/Node/Docker on laptops, deploy CricPulse Pro once on your <strong>Oracle Cloud Always-Free ARM VM (24 GB RAM)</strong> with a free domain + Caddy auto-HTTPS. Every buyer simply logs into their browser on <strong>macOS, Windows, Android, or iOS (PWA)</strong> — and HTTPS guarantees Webcam, Screen Share, and YouTube Live Streaming work everywhere!
            </p>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-display text-xl font-bold uppercase text-sky-500">
              <Laptop className="h-5 w-5" /> Self-Hosted Docker Deploy Kit Included
            </div>
            <p className="text-xs leading-relaxed text-theme-secondary">
              Need an isolated private server or offline stadium setup? Every purchase generates a downloadable <strong>Deploy Kit (.zip)</strong> with pre-configured `docker-compose.yml`, `.env`, `Caddyfile`, and Mac/Windows Docker launchers.
            </p>
          </div>
        </Card>

        {/* Paid Commercial Pricing Tiers */}
        <section id="pricing" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-bold uppercase text-theme-primary">
              Commercial Tournament Licenses
            </h2>
            <p className="text-sm text-theme-muted">
              No free trials — serious commercial licensing for city, district, and franchise cricket leagues.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {plans.map((plan, idx) => {
              const isSelected = selectedPlan === plan.code;
              return (
                <motion.div key={plan.code} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.08 }}>
                  <Card glow={plan.is_popular || isSelected} className={`h-full p-6 flex flex-col justify-between ${isSelected ? "ring-2 ring-amber-400" : ""}`}>
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-2xl font-bold uppercase text-theme-primary">{plan.name}</h3>
                        {plan.is_popular && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-950">
                            <Crown className="h-3 w-3" /> Best Value
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-theme-muted">{plan.tagline}</p>
                      <div className="my-5 flex items-baseline gap-1.5">
                        <span className="font-mono text-4xl font-bold text-theme-primary">{formatINR(plan.price_inr)}</span>
                        <span className="text-xs text-theme-muted">/ {plan.duration_days} days</span>
                      </div>
                      <ul className="space-y-2.5 text-xs text-theme-secondary">
                        {(plan.features || []).map((f: string) => (
                          <li key={f} className="flex items-start gap-2">
                            <Check className="h-4 w-4 shrink-0 text-emerald-500" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <a href="#checkout" className="mt-6 block">
                      <Button className="w-full" variant={isSelected ? "gold" : plan.is_popular ? "primary" : "outline"} onClick={() => setSelectedPlan(plan.code)}>
                        {isSelected ? "Selected — Complete Checkout ↓" : `Select ${plan.name}`}
                      </Button>
                    </a>
                  </Card>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* Checkout & Deploy Kit */}
        <section id="checkout" className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 sm:p-8 space-y-4">
            <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase text-theme-primary">
              <CreditCard className="h-6 w-6 text-amber-500" /> Instant Purchase (Razorpay + Resend Email)
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-2.5 py-0.5 font-semibold ${paymentConfig?.razorpay_configured ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-600 dark:text-amber-300"}`}>
                {paymentConfig?.razorpay_configured
                  ? `Live Razorpay Checkout (${paymentConfig.razorpay_key_id})`
                  : "Razorpay Keys Not Set — Sandbox Test Checkout Active (Configure in Super Admin -> LAN & Backups)"}
              </span>
            </div>
            <p className="text-xs text-theme-muted">
              Selected Tier: <strong className="text-amber-500 uppercase">{selectedPlan.replace("_", " ")}</strong>
            </p>
            <form onSubmit={handleCheckout} className="space-y-3">
              <Input placeholder="League / Organization Name *" value={buyerForm.organization_name} onChange={(e) => setBuyerForm({ ...buyerForm, organization_name: e.target.value })} required />
              <div className="grid gap-3 sm:grid-cols-2">
                <Input placeholder="Buyer / Super Admin Full Name *" value={buyerForm.buyer_name} onChange={(e) => setBuyerForm({ ...buyerForm, buyer_name: e.target.value })} required />
                <Input type="email" placeholder="Super Admin Email *" value={buyerForm.buyer_email} onChange={(e) => setBuyerForm({ ...buyerForm, buyer_email: e.target.value })} required />
              </div>
              <Input placeholder="Target Environment (Oracle Cloud / Docker)" value={buyerForm.device_label} onChange={(e) => setBuyerForm({ ...buyerForm, device_label: e.target.value })} />
              <Button type="submit" variant="gold" size="xl" className="w-full" disabled={submitting}>
                {submitting ? "Processing Checkout..." : "Buy License & Email Receipt"}
              </Button>
            </form>
          </Card>

          {issuedLicense ? (
            <Card glow className="p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-9 w-9 text-emerald-500" />
                <div>
                  <h3 className="font-display text-2xl font-bold text-theme-primary">License Activated &amp; Emailed!</h3>
                  <p className="text-xs text-theme-muted">
                    Email receipt status: <strong>{issuedLicense.email_receipt?.status || "dispatched"}</strong>
                  </p>
                </div>
              </div>
              <div className="surface-inset rounded-xl p-4 space-y-2">
                <div className="text-[11px] uppercase text-theme-muted">Official License Key</div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xl font-bold text-sky-500">{issuedLicense.license_key}</span>
                  <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(issuedLicense.license_key); push({ title: "Copied", variant: "success" }); }}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <div className="text-xs text-theme-secondary">Valid {issuedLicense.days_remaining} days · Ref: {issuedLicense.payment_reference}</div>
              </div>
              <a href={`/api/seller/bundle/${issuedLicense.license_key}`} download>
                <Button variant="primary" size="lg" className="w-full">
                  <Download className="h-4 w-4" /> Download Oracle / Docker Deploy Kit (.zip)
                </Button>
              </a>
            </Card>
          ) : (
            <Card className="p-6 sm:p-8 flex flex-col justify-center space-y-3">
              <ShieldCheck className="h-10 w-10 text-emerald-500" />
              <h3 className="font-display text-xl font-bold uppercase text-theme-primary">
                Instant Cloud + Multi-OS Delivery
              </h3>
              <ul className="space-y-2 text-xs text-theme-secondary list-disc list-inside">
                <li><strong>Real Payment Verification:</strong> Supports live Razorpay Checkout when `RAZORPAY_KEY_ID` &amp; `RAZORPAY_KEY_SECRET` are configured (or Sandbox Test mode).</li>
                <li><strong>Resend Email Receipt:</strong> Automatically emails the License Key to your buyer email via Resend.</li>
                <li><strong>Works Everywhere:</strong> Access via Chrome/Safari PWA on <Smartphone className="inline h-3 w-3" /> Android, iOS, Mac &amp; Windows, or deploy with the included `.zip` kit on Oracle Free Tier.</li>
              </ul>
            </Card>
          )}
        </section>
      </main>
    </div>
  );
}
