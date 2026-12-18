import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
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
  Lock,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";

const DEMO_TEAMS = [
  { name: "Royal Strikers", short: "RS", color: "#F59E0B" },
  { name: "Deccan Titans", short: "DT", color: "#00D4FF" },
  { name: "Sahyadri Warriors", short: "SW", color: "#A855F7" },
];

function formatINR(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as any).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

export function StorefrontPage() {
  const [plans, setPlans] = useState<any[]>([]);
  const [payConfig, setPayConfig] = useState<any>(null);
  const [selectedPlan, setSelectedPlan] = useState("district_pro");
  const [uspTab, setUspTab] = useState<"auction" | "scorer" | "studio">("auction");

  // Interactive Auction Demo
  const [simBid, setSimBid] = useState(500000);
  const [simTeamIdx, setSimTeamIdx] = useState(0);
  const [simSold, setSimSold] = useState(false);

  // Interactive Scorer Demo
  const [simRuns, setSimRuns] = useState(142);
  const [simWkts, setSimWkts] = useState(3);
  const [simBalls, setSimBalls] = useState(94);
  const [simComm, setSimComm] = useState("15.4: FOUR! Driven cleanly through extra cover!");

  // Checkout state
  const [form, setForm] = useState({ buyer_name: "", buyer_email: "", organization_name: "", device_label: "Oracle Cloud (HTTPS)" });
  const [issued, setIssued] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/plans").then((r) => r.json()).then(setPlans).catch(() => {});
    fetch("/api/payment-config").then((r) => r.json()).then(setPayConfig).catch(() => {});
  }, []);

  const handleBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const orderRes = await fetch("/api/checkout/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_code: selectedPlan, ...form }),
      });
      const order = await orderRes.json();
      if (!orderRes.ok) throw new Error(order.detail || "Order failed");

      let payId = `pay_sandbox_${Date.now()}`;
      let sig = "sandbox";

      if (order.mode === "live") {
        const ok = await loadRazorpay();
        if (!ok) throw new Error("Failed to load Razorpay Checkout SDK");
        const rzpData = await new Promise<any>((resolve, reject) => {
          const rzp = new (window as any).Razorpay({
            key: order.key_id,
            amount: order.amount_paise,
            currency: order.currency,
            name: "Satuu Bidder Pro",
            description: order.plan_name,
            order_id: order.order_id,
            prefill: { name: form.buyer_name, email: form.buyer_email },
            handler: (resp: any) => resolve(resp),
            modal: { ondismiss: () => reject(new Error("Payment cancelled")) },
          });
          rzp.open();
        });
        payId = rzpData.razorpay_payment_id;
        sig = rzpData.razorpay_signature;
      }

      const verRes = await fetch("/api/checkout/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan_code: selectedPlan,
          ...form,
          razorpay_order_id: order.order_id,
          razorpay_payment_id: payId,
          razorpay_signature: sig,
        }),
      });
      const ver = await verRes.json();
      if (!verRes.ok) throw new Error(ver.detail || "Verification failed");
      setIssued(ver);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const team = DEMO_TEAMS[simTeamIdx];

  return (
    <div className="stadium-bg relative min-h-screen overflow-x-hidden">
      {/* Stadium Floodlight & Pitch Backdrop */}
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" className="pointer-events-none fixed inset-0 h-full w-full opacity-55">
        <ellipse cx="720" cy="770" rx="680" ry="260" fill="rgba(16,185,129,0.22)" stroke="rgba(52,211,153,0.3)" strokeWidth="3" strokeDasharray="10 8" />
        <polygon points="688,695 752,695 778,845 662,845" fill="rgba(217,119,6,0.35)" stroke="#fff" strokeWidth="2" />
      </svg>

      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#040712]/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-purple-600">
              <Trophy className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="font-display text-xl font-bold tracking-wider">SATUU BIDDER PRO <span className="text-cyan-400">SELLER STORE</span></div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400">Independent Commercial Licensing Platform</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a href="#pricing" className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold uppercase text-slate-950 hover:brightness-110">Buy License</a>
            <Link to="/vendor" className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400">
              <Lock className="h-3.5 w-3.5" /> Vendor Console
            </Link>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-7xl space-y-12 px-4 py-10 sm:px-6">
        <div className="glass-card rounded-3xl p-8 sm:p-12 grid gap-8 lg:grid-cols-12 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-400/15 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-300">
              <Sparkles className="h-3.5 w-3.5" /> Complete Cricket League Operating System
            </div>
            <h1 className="font-display text-4xl sm:text-6xl font-bold uppercase leading-[1.05]">
              IPL Auctions, Match Scoring &amp; <span className="text-cyan-400">Live Camera Studio</span>
            </h1>
            <p className="text-sm sm:text-base text-slate-300">
              Purchase a commercial license to unlock your dedicated Customer Super Admin workspace, cross-platform deploy kit (Oracle Cloud HTTPS + Mac/Windows/Android/iOS PWA), built-in YouTube/Instagram streaming studio, and full match commentary engine.
            </p>
          </div>
          <div className="lg:col-span-5 grid grid-cols-2 gap-3 text-xs">
            {[
              [Radio, "No OBS Required", "Built-in 1080p camera & screen compositor + YouTube/IG RTMP."],
              [Activity, "Ball-by-Ball Scorer", "Live commentary, strike rotation, undo & automatic NRR table."],
              [Globe, "Oracle Free Tier Ready", "Host once on HTTPS — runs on Mac, Win, Android & iOS."],
              [ShieldCheck, "Zero Free Trials", "High-value commercial licensing with instant key delivery."],
            ].map(([Icon, title, desc]: any) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-slate-950/55 p-4 space-y-1">
                <Icon className="h-5 w-5 text-cyan-400" />
                <div className="font-display text-base font-bold">{title}</div>
                <p className="text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Interactive USP Demo */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-3xl font-bold uppercase">Feel the Application Live</h2>
            <div className="flex gap-2">
              {[["auction", "1. Auction Hammer"], ["scorer", "2. Match Scorer"], ["studio", "3. Broadcast Studio"]].map(([id, lbl]) => (
                <button
                  key={id}
                  onClick={() => setUspTab(id as any)}
                  className={`rounded-lg px-3 py-2 text-xs font-bold uppercase ${uspTab === id ? "bg-amber-400 text-slate-950" : "border border-white/15 bg-slate-900/60 text-slate-300"}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="glass-card rounded-3xl p-6 sm:p-8">
            {uspTab === "auction" && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <button disabled={simSold} onClick={() => { setSimBid((b) => b + 100000); setSimTeamIdx((i) => (i + 1) % DEMO_TEAMS.length); }} className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-40">
                    <Gavel className="inline h-4 w-4 mr-1" /> Simulate Bid (+₹1,00,000)
                  </button>
                  <button disabled={simSold} onClick={() => setSimSold(true)} className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-40">
                    Trigger Hammer: SOLD!
                  </button>
                  <button onClick={() => { setSimSold(false); setSimBid(500000); }} className="rounded-lg border border-white/20 px-4 py-2 text-xs font-bold">
                    <RotateCcw className="inline h-4 w-4 mr-1" /> Reset
                  </button>
                </div>
                {simSold ? (
                  <motion.div initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-2xl border-2 border-amber-400 bg-amber-400/15 p-8 text-center">
                    <div className="font-display text-5xl font-bold text-amber-400">SOLD TO {team.name.toUpperCase()}!</div>
                    <div className="mt-2 font-mono text-3xl font-bold">{formatINR(simBid)}</div>
                  </motion.div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-950/60 p-6">
                    <div>
                      <div className="font-mono text-xs text-cyan-400">LOT #001 · MARQUEE BATSMAN</div>
                      <div className="font-display text-4xl font-bold">AARAV SHARMA</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-amber-300">HOLDING BID: {team.name}</div>
                      <div className="font-mono text-4xl font-bold text-amber-300">{formatINR(simBid)}</div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {uspTab === "scorer" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between">
                  <div className="font-display text-2xl font-bold">Royal Strikers vs Deccan Titans</div>
                  <div className="font-mono text-3xl font-bold text-emerald-400">{simRuns}/{simWkts} ({Math.floor(simBalls / 6)}.{simBalls % 6} ov)</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 text-sm">{simComm}</div>
                <div className="flex flex-wrap gap-2">
                  {[0, 1, 4, 6].map((r) => (
                    <button key={r} onClick={() => { setSimRuns((x) => x + r); setSimBalls((b) => b + 1); setSimComm(`Scored ${r} run(s)!`); }} className="rounded-lg border border-white/20 px-4 py-2 text-xs font-bold hover:border-cyan-400">
                      +{r} Runs
                    </button>
                  ))}
                  <button onClick={() => { setSimWkts((w) => Math.min(10, w + 1)); setSimBalls((b) => b + 1); setSimComm("WICKET! Clean bowled!"); }} className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold">
                    Wicket
                  </button>
                </div>
              </div>
            )}

            {uspTab === "studio" && (
              <div className="rounded-2xl border border-cyan-400/40 bg-slate-950/80 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div>
                  <div className="font-mono text-xs text-rose-400 font-bold">● ZERO-OBS CAMERA COMPOSITOR</div>
                  <div className="font-display text-2xl font-bold mt-1">Connect Webcam → Auto-Overlay IPL Bidding Bar → Stream to YouTube / Instagram</div>
                </div>
                <div className="font-mono text-xl font-bold text-amber-300">1280×720 HD · 4500 kbps</div>
              </div>
            )}
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="grid gap-6 md:grid-cols-3">
          {plans.map((p) => (
            <div key={p.code} className={`glass-card rounded-2xl p-6 flex flex-col justify-between ${selectedPlan === p.code ? "ring-2 ring-amber-400" : ""}`}>
              <div>
                <div className="flex justify-between items-center">
                  <h3 className="font-display text-2xl font-bold uppercase">{p.name}</h3>
                  {p.is_popular && <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-bold text-slate-950"><Crown className="inline h-3 w-3 mr-0.5" />Popular</span>}
                </div>
                <p className="mt-1 text-xs text-slate-400">{p.tagline}</p>
                <div className="my-5 font-mono text-4xl font-bold">{formatINR(p.price_inr)} <span className="text-xs text-slate-400 font-sans">/ {p.duration_days}d</span></div>
                <ul className="space-y-2 text-xs text-slate-300">
                  {(p.features || []).map((f: string) => <li key={f} className="flex gap-2"><Check className="h-4 w-4 text-emerald-400 shrink-0" />{f}</li>)}
                </ul>
              </div>
              <a href="#checkout" className="mt-6 block">
                <button onClick={() => setSelectedPlan(p.code)} className={`w-full rounded-xl py-2.5 text-sm font-bold ${selectedPlan === p.code ? "bg-amber-400 text-slate-950" : "bg-sky-500 text-white"}`}>
                  {selectedPlan === p.code ? "Selected Plan ↓" : `Choose ${p.name}`}
                </button>
              </a>
            </div>
          ))}
        </section>

        {/* Checkout */}
        <section id="checkout" className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={handleBuy} className="glass-card rounded-2xl p-6 space-y-4">
            <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase"><CreditCard className="h-6 w-6 text-amber-400" /> Razorpay Checkout</h2>
            <div className={`rounded-lg px-3 py-2 text-xs font-semibold ${payConfig?.razorpay_configured ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-200"}`}>
              {payConfig?.razorpay_configured ? `Live Razorpay Active (${payConfig.razorpay_key_id})` : "Sandbox Test Checkout (Configure Razorpay Keys in /vendor)"}
            </div>
            {error && <div className="rounded-lg bg-rose-500/20 p-3 text-xs text-rose-200">{error}</div>}
            <input required placeholder="Organization / League Name" value={form.organization_name} onChange={(e) => setForm({ ...form, organization_name: e.target.value })} className="w-full rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2.5 text-sm" />
            <div className="grid sm:grid-cols-2 gap-3">
              <input required placeholder="Buyer Name" value={form.buyer_name} onChange={(e) => setForm({ ...form, buyer_name: e.target.value })} className="w-full rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2.5 text-sm" />
              <input required type="email" placeholder="Buyer Email" value={form.buyer_email} onChange={(e) => setForm({ ...form, buyer_email: e.target.value })} className="w-full rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2.5 text-sm" />
            </div>
            <button disabled={busy} type="submit" className="w-full rounded-xl bg-amber-400 py-3 font-display text-lg font-bold uppercase text-slate-950">
              {busy ? "Processing..." : "Buy Commercial License"}
            </button>
          </form>

          {issued ? (
            <div className="glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-3 text-emerald-400"><CheckCircle2 className="h-8 w-8" /><h3 className="font-display text-2xl font-bold text-white">License Issued!</h3></div>
              <div className="rounded-xl border border-cyan-400/40 bg-slate-950/80 p-4 flex items-center justify-between">
                <span className="font-mono text-xl font-bold text-cyan-300">{issued.license_key}</span>
                <button onClick={() => navigator.clipboard.writeText(issued.license_key)} className="rounded border border-white/20 p-2"><Copy className="h-4 w-4" /></button>
              </div>
              <p className="text-xs text-slate-300">Paste this key into your Customer App → Super Admin → Subscription tab.</p>
              <a href={`/api/bundle/${issued.license_key}`} download className="flex items-center justify-center gap-2 rounded-xl bg-sky-500 py-3 text-sm font-bold text-white">
                <Download className="h-4 w-4" /> Download Customer Deploy Kit (.zip)
              </a>
            </div>
          ) : (
            <div className="glass-card rounded-2xl p-6 flex flex-col justify-center space-y-2 text-xs text-slate-300">
              <div className="font-display text-xl font-bold text-white">Separated Seller &amp; Customer Architecture</div>
              <p>This Seller Platform runs independently on its own database and server. When a customer buys here, they get a License Key that their Customer Tournament Server verifies against this Seller Server.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
