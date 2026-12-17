import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Download,
  Gavel,
  Globe,
  Laptop,
  MonitorPlay,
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

export function SellerPage() {
  const { push } = useToastStore();
  const { theme, setTheme } = useThemeStore();

  // Interactive "Feel the Application" live mini-simulator state (isolated from real auction DB)
  const [simBid, setSimBid] = useState(500000);
  const [simTeamIdx, setSimTeamIdx] = useState(0);
  const [simSold, setSimSold] = useState(false);

  const [selectedPlan, setSelectedPlan] = useState("district_pro");
  const [buyerForm, setBuyerForm] = useState({
    buyer_name: "",
    buyer_email: "",
    organization_name: "",
    device_label: "Oracle Cloud / Primary Laptop",
  });
  const [issuedLicense, setIssuedLicense] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: plans = [] } = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: () => apiFetch<any[]>("/subscriptions/plans"),
  });

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<any>("/seller/purchase", {
        method: "POST",
        body: JSON.stringify({
          plan_code: selectedPlan,
          ...buyerForm,
        }),
      });
      if (res.remember_token) {
        try {
          window.localStorage?.setItem("cricpulse_sub_remember", res.remember_token);
        } catch {
          // ignore
        }
      }
      setIssuedLicense(res);
      push({
        title: "License Purchased!",
        description: `Key ${res.license_key} generated. Download your cross-platform software bundle below.`,
        variant: "gold",
      });
    } catch (err: any) {
      push({ title: "Purchase Failed", description: err.message, variant: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const simTeam = DEMO_TEAMS[simTeamIdx];

  return (
    <div className="stadium-bg min-h-screen flex flex-col">
      {/* Standalone Commercial Storefront Header (decoupled from auction app) */}
      <header className="theme-header sticky top-0 z-40 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-purple-600 shadow-md">
              <Trophy className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="font-display text-xl font-bold tracking-wider text-theme-primary leading-none">
                CRICPULSE <span className="text-sky-500">PRO</span>
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-theme-muted">
                Commercial Auction &amp; Live Broadcast Suite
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
            <a href="#demo">
              <Button variant="outline" size="sm">Feel the Demo</Button>
            </a>
            <a href="#pricing">
              <Button variant="gold" size="sm">Buy Software</Button>
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-12 px-4 py-8 sm:px-6">
        {/* Commercial Value Proposition Hero */}
        <Card glow className="relative overflow-hidden p-8 sm:p-12">
          <StadiumLightSweep />
          <div className="relative grid gap-8 lg:grid-cols-12 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-300">
                <Sparkles className="h-3.5 w-3.5" /> Built for Multi-Lakh &amp; Crore Cricket Auctions
              </div>
              <h1 className="font-display text-[clamp(2.2rem,4.5vw,4rem)] font-bold uppercase tracking-wide text-theme-primary leading-[1.05]">
                Run IPL-Style Auctions &amp;{" "}
                <span className="bg-gradient-to-r from-sky-500 via-purple-500 to-amber-500 bg-clip-text text-transparent">
                  Stream Live Without OBS
                </span>
              </h1>
              <p className="text-sm sm:text-base text-theme-secondary max-w-2xl">
                Stop fumbling with spreadsheets and complicated OBS plugins. CricPulse Pro combines real-time multi-table bidding, automated purse math, a built-in live camera &amp; YouTube/Instagram streaming studio, and cross-platform deployment on Mac, Windows, Android, iOS, and Oracle Cloud.
              </p>

              <div className="flex flex-wrap gap-3 pt-2">
                <a href="#pricing">
                  <Button variant="gold" size="lg">
                    <Crown className="h-4 w-4" /> Buy Commercial License
                  </Button>
                </a>
                <a href="#demo">
                  <Button variant="primary" size="lg">
                    <MonitorPlay className="h-4 w-4" /> Try Interactive Feel
                  </Button>
                </a>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 gap-3">
              {[
                { icon: Radio, title: "Built-In Live Studio", desc: "Camera + Overlays + YouTube/IG RTMP built in — zero OBS setup." },
                { icon: Laptop, title: "Mac & Windows Bundle", desc: "One-click local launcher or offline LAN venue mode." },
                { icon: Smartphone, title: "Android & iOS Ready", desc: "Installable PWA for team tables, bidders & players." },
                { icon: Globe, title: "Oracle Cloud Free Tier", desc: "Includes Caddy auto-HTTPS & free domain Docker config." },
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

        {/* Interactive "Feel the Application" Mini Auction Simulator */}
        <section id="demo" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl font-bold uppercase text-theme-primary">
                Feel the IPL Auction Experience
              </h2>
              <p className="text-xs text-theme-muted">
                Interactive broadcast preview — click Simulate Bid or Trigger Hammer to experience live animations
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="md"
                disabled={simSold}
                onClick={() => {
                  setSimBid((b) => b + 100000);
                  setSimTeamIdx((i) => (i + 1) % DEMO_TEAMS.length);
                }}
              >
                <Gavel className="h-4 w-4" /> Simulate Bid (+₹1,00,000)
              </Button>
              <Button variant="gold" size="md" disabled={simSold} onClick={() => setSimSold(true)}>
                <Trophy className="h-4 w-4" /> Hammer: SOLD!
              </Button>
              <Button
                variant="outline"
                size="md"
                onClick={() => {
                  setSimSold(false);
                  setSimBid(500000);
                  setSimTeamIdx(0);
                }}
              >
                <RotateCcw className="h-4 w-4" /> Reset Demo
              </Button>
            </div>
          </div>

          <Card glow className="relative overflow-hidden p-6 sm:p-8">
            <StadiumLightSweep />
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
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-amber-400 px-2 py-0.5 font-mono text-xs font-bold text-slate-950">
                      LOT #001 · MARQUEE
                    </span>
                    <span className="text-xs font-bold uppercase tracking-widest text-sky-500">
                      Right-Hand Explosive Opener
                    </span>
                  </div>
                  <h3 className="font-display text-4xl font-bold uppercase text-theme-primary">
                    Aarav Sharma
                  </h3>
                  <div className="grid grid-cols-4 gap-2 max-w-md">
                    {[["MAT", "68"], ["RUNS", "2,410"], ["AVG", "43.8"], ["SR", "148.6"]].map(([l, v]) => (
                      <div key={l} className="surface-inset rounded-lg p-2 text-center">
                        <div className="text-[10px] text-theme-muted">{l}</div>
                        <div className="font-mono text-sm font-bold text-theme-primary">{v}</div>
                      </div>
                    ))}
                  </div>
                  <div className="relative flex flex-wrap items-center gap-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
                    <BidPulseWave triggerKey={simBid} />
                    <div>
                      <div className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-300">Current Highest Bid</div>
                      <motion.div key={simBid} initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="font-mono text-3xl font-bold text-theme-primary">
                        {formatINR(simBid)}
                      </motion.div>
                    </div>
                    <div className="ml-auto flex items-center gap-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2">
                      <TeamCrest shortName={simTeam.short} primaryColor={simTeam.color} size="sm" />
                      <div>
                        <div className="text-[10px] text-theme-muted">Holding Paddle</div>
                        <div className="font-display text-base font-bold text-theme-primary">{simTeam.name}</div>
                      </div>
                    </div>
                  </div>
                </div>
                <CountdownRing remaining={18} total={30} size={110} />
              </div>
            )}
          </Card>
        </section>

        {/* Paid Commercial Pricing Tiers (Zero Free Trial) */}
        <section id="pricing" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-bold uppercase text-theme-primary">
              Commercial Tournament Licenses
            </h2>
            <p className="text-sm text-theme-muted">
              Every license includes the full cross-platform software bundle (macOS, Windows, Android, iOS &amp; Oracle Cloud) + Built-In Broadcast Studio.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {plans.map((plan, idx) => {
              const isSelected = selectedPlan === plan.code;
              return (
                <motion.div
                  key={plan.code}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.08 }}
                >
                  <Card
                    glow={plan.is_popular || isSelected}
                    className={`h-full p-6 flex flex-col justify-between transition-all ${
                      isSelected ? "ring-2 ring-amber-400" : ""
                    }`}
                  >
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
                        <span className="font-mono text-4xl font-bold text-theme-primary">
                          {formatINR(plan.price_inr)}
                        </span>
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
                      <Button
                        className="w-full"
                        variant={isSelected ? "gold" : plan.is_popular ? "primary" : "outline"}
                        onClick={() => setSelectedPlan(plan.code)}
                      >
                        {isSelected ? "Selected — Complete Checkout ↓" : `Select ${plan.name}`}
                      </Button>
                    </a>
                  </Card>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* Checkout & Cross-Platform Bundle Delivery */}
        <section id="checkout" className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 sm:p-8 space-y-4">
            <h2 className="font-display text-2xl font-bold uppercase text-theme-primary">
              Instant Purchase &amp; Bundle Delivery
            </h2>
            <p className="text-xs text-theme-muted">
              Selected Tier: <strong className="text-amber-500 uppercase">{selectedPlan.replace("_", " ")}</strong>
            </p>
            <form onSubmit={handlePurchase} className="space-y-3">
              <Input
                placeholder="League / Association / Organization Name *"
                value={buyerForm.organization_name}
                onChange={(e) => setBuyerForm({ ...buyerForm, organization_name: e.target.value })}
                required
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  placeholder="Buyer / Super Admin Full Name *"
                  value={buyerForm.buyer_name}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_name: e.target.value })}
                  required
                />
                <Input
                  type="email"
                  placeholder="Super Admin Email *"
                  value={buyerForm.buyer_email}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_email: e.target.value })}
                  required
                />
              </div>
              <Input
                placeholder="Deployment Target (e.g. Oracle Cloud / Mac / Windows)"
                value={buyerForm.device_label}
                onChange={(e) => setBuyerForm({ ...buyerForm, device_label: e.target.value })}
              />
              <Button type="submit" variant="gold" size="xl" className="w-full" disabled={submitting}>
                {submitting ? "Generating License & Bundle..." : "Buy Software & Generate Bundle"}
              </Button>
            </form>
          </Card>

          {issuedLicense ? (
            <Card glow className="p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-9 w-9 text-emerald-500" />
                <div>
                  <h3 className="font-display text-2xl font-bold text-theme-primary">Purchase Confirmed!</h3>
                  <p className="text-xs text-theme-muted">Your Super Admin subscription is active &amp; remembered.</p>
                </div>
              </div>

              <div className="surface-inset rounded-xl p-4 space-y-2">
                <div className="text-[11px] uppercase text-theme-muted">License Key</div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xl font-bold text-sky-500">{issuedLicense.license_key}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(issuedLicense.license_key);
                      push({ title: "License Key Copied", variant: "success" });
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <div className="text-xs text-theme-secondary">
                  Valid for <strong>{issuedLicense.days_remaining} days</strong> · Payment Ref: {issuedLicense.payment_reference}
                </div>
              </div>

              <a href={`/api/seller/bundle/${issuedLicense.license_key}`} download>
                <Button variant="primary" size="lg" className="w-full">
                  <Download className="h-4 w-4" /> Download Cross-Platform Bundle (.zip)
                </Button>
              </a>
              <p className="text-[11px] text-theme-muted">
                Includes Mac/Linux launcher, Windows `.bat`, Oracle Cloud + Caddy HTTPS files, and Android/iOS PWA setup guide.
              </p>
            </Card>
          ) : (
            <Card className="p-6 sm:p-8 flex flex-col justify-center space-y-3">
              <ShieldCheck className="h-10 w-10 text-emerald-500" />
              <h3 className="font-display text-xl font-bold uppercase text-theme-primary">
                What You Receive Immediately After Purchase
              </h3>
              <ul className="space-y-2 text-xs text-theme-secondary list-disc list-inside">
                <li>A dedicated License Key bound to your Super Admin account and remembered across server restarts.</li>
                <li>Downloadable <strong>Cross-Platform Software Bundle (.zip)</strong> for macOS, Windows, Linux, Android, and iOS.</li>
                <li>Pre-configured <strong>Oracle Cloud Always-Free VM</strong> + free domain auto-HTTPS (`Caddyfile`) templates.</li>
                <li>Unlocked <strong>In-App Broadcast Studio</strong> with camera compositor and YouTube/Instagram RTMP live streaming.</li>
              </ul>
            </Card>
          )}
        </section>
      </main>
    </div>
  );
}
