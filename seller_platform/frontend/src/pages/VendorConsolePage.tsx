import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Key, Lock, Mail, Plus, ShieldCheck } from "lucide-react";

export function VendorConsolePage() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("cricpulse_vendor_token"));
  const [loginForm, setLoginForm] = useState({ identifier: "vendor", password: "" });
  const [dash, setDash] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [keysForm, setKeysForm] = useState({ razorpay_key_id: "", razorpay_key_secret: "", resend_api_key: "", email_from: "" });
  const [issueForm, setIssueForm] = useState({ plan_code: "district_pro", buyer_name: "", buyer_email: "", organization_name: "" });
  const [testEmail, setTestEmail] = useState("");

  const loadDash = async (tok: string) => {
    const res = await fetch("/api/vendor/dashboard", { headers: { Authorization: `Bearer ${tok}` } });
    if (res.status === 401) {
      localStorage.removeItem("cricpulse_vendor_token");
      setToken(null);
      return;
    }
    setDash(await res.json());
  };

  useEffect(() => {
    if (token) loadDash(token);
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/vendor/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(loginForm),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.detail || "Login failed");
      return;
    }
    localStorage.setItem("cricpulse_vendor_token", data.access_token);
    setToken(data.access_token);
    setMsg(null);
  };

  if (!token) {
    return (
      <div className="stadium-bg min-h-screen flex items-center justify-center p-4">
        <form onSubmit={handleLogin} className="glass-card w-full max-w-md rounded-2xl p-8 space-y-4">
          <div className="flex items-center gap-2 font-display text-2xl font-bold uppercase"><Lock className="h-6 w-6 text-amber-400" /> Vendor Seller Console</div>
          <p className="text-xs text-slate-400">Private Seller-side portal (separate from customer tournament apps). Default demo: <code>vendor</code> / <code>Vendor@2026</code></p>
          {msg && <div className="rounded bg-rose-500/20 p-2 text-xs text-rose-200">{msg}</div>}
          <input placeholder="Vendor Username or Email" value={loginForm.identifier} onChange={(e) => setLoginForm({ ...loginForm, identifier: e.target.value })} className="w-full rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-sm" />
          <input type="password" placeholder="Vendor Password" value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} className="w-full rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-sm" />
          <button type="submit" className="w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-slate-950">Sign In as Vendor</button>
          <Link to="/" className="block text-center text-xs text-cyan-400 hover:underline">← Back to Storefront</Link>
        </form>
      </div>
    );
  }

  return (
    <div className="stadium-bg min-h-screen p-6 space-y-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold uppercase">Private Vendor &amp; Licensing Console</h1>
            <p className="text-xs text-slate-400">Manage customer licenses, Razorpay merchant keys &amp; Resend emails</p>
          </div>
          <div className="flex gap-2">
            <Link to="/" className="rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold"><ArrowLeft className="inline h-3.5 w-3.5 mr-1" /> Storefront</Link>
            <button onClick={() => { localStorage.removeItem("cricpulse_vendor_token"); setToken(null); }} className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold">Logout</button>
          </div>
        </div>

        {msg && <div className="rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-2.5 text-xs text-cyan-200">{msg}</div>}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="glass-card rounded-xl p-5"><div className="text-xs text-slate-400">Total Revenue</div><div className="font-mono text-3xl font-bold text-amber-400">₹{Number(dash?.total_revenue_inr || 0).toLocaleString("en-IN")}</div></div>
          <div className="glass-card rounded-xl p-5"><div className="text-xs text-slate-400">Active Licenses</div><div className="font-mono text-3xl font-bold text-emerald-400">{dash?.active_licenses || 0} / {dash?.total_licenses || 0}</div></div>
          <div className="glass-card rounded-xl p-5"><div className="text-xs text-slate-400">Gateways</div><div className="mt-1 text-xs">Razorpay: <strong>{dash?.integrations?.razorpay_configured ? "LIVE" : "Sandbox"}</strong> · Resend: <strong>{dash?.integrations?.resend_configured ? "LIVE" : "Local Log"}</strong></div></div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Save Razorpay + Resend Keys */}
          <div className="glass-card rounded-2xl p-6 space-y-3">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase"><Key className="h-5 w-5 text-cyan-400" /> Vendor Payment &amp; Email Keys</h2>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input placeholder={`Razorpay Key ID (${dash?.integrations?.razorpay_key_id_preview || "rzp_test_..."})`} value={keysForm.razorpay_key_id} onChange={(e) => setKeysForm({ ...keysForm, razorpay_key_id: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
              <input type="password" placeholder="Razorpay Key Secret" value={keysForm.razorpay_key_secret} onChange={(e) => setKeysForm({ ...keysForm, razorpay_key_secret: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
              <input type="password" placeholder="Resend API Key (re_...)" value={keysForm.resend_api_key} onChange={(e) => setKeysForm({ ...keysForm, resend_api_key: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
              <input placeholder="From Email" value={keysForm.email_from} onChange={(e) => setKeysForm({ ...keysForm, email_from: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  const body: any = {};
                  Object.entries(keysForm).forEach(([k, v]) => { if (v) body[k] = v; });
                  await fetch("/api/vendor/integrations", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
                  setKeysForm({ razorpay_key_id: "", razorpay_key_secret: "", resend_api_key: "", email_from: "" });
                  setMsg("Vendor Razorpay & Resend keys saved!");
                  loadDash(token);
                }}
                className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950"
              >
                Save Keys
              </button>
              <input type="email" placeholder="Test email..." value={testEmail} onChange={(e) => setTestEmail(e.target.value)} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
              <button
                onClick={async () => {
                  if (!testEmail) return;
                  const r = await fetch("/api/vendor/test-email", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ to_email: testEmail }) });
                  const d = await r.json();
                  setMsg(`Email status: ${d.status} (${d.detail || d.mode})`);
                  loadDash(token);
                }}
                className="rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-white"
              >
                <Mail className="inline h-3.5 w-3.5 mr-1" /> Test Email
              </button>
            </div>
          </div>

          {/* Issue Manual License */}
          <div className="glass-card rounded-2xl p-6 space-y-3">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold uppercase"><Plus className="h-5 w-5 text-emerald-400" /> Issue Customer License Manually</h2>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <select value={issueForm.plan_code} onChange={(e) => setIssueForm({ ...issueForm, plan_code: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs">
                <option value="league_standard">Single League Pass (₹14,999)</option>
                <option value="district_pro">District &amp; City Pro (₹34,999)</option>
                <option value="mega_enterprise">Premier Enterprise (₹79,999)</option>
              </select>
              <input placeholder="Organization" value={issueForm.organization_name} onChange={(e) => setIssueForm({ ...issueForm, organization_name: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
              <input placeholder="Buyer Name" value={issueForm.buyer_name} onChange={(e) => setIssueForm({ ...issueForm, buyer_name: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
              <input placeholder="Buyer Email" value={issueForm.buyer_email} onChange={(e) => setIssueForm({ ...issueForm, buyer_email: e.target.value })} className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-2 text-xs" />
            </div>
            <button
              onClick={async () => {
                const r = await fetch("/api/vendor/licenses/issue", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(issueForm) });
                const d = await r.json();
                setMsg(r.ok ? `Issued key: ${d.license_key}` : d.detail);
                setIssueForm({ plan_code: "district_pro", buyer_name: "", buyer_email: "", organization_name: "" });
                loadDash(token);
              }}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-white"
            >
              Generate Customer Key
            </button>
          </div>
        </div>

        {/* Issued Licenses Table */}
        <div className="glass-card rounded-2xl p-6 overflow-x-auto">
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold uppercase"><ShieldCheck className="h-5 w-5 text-amber-400" /> Issued Customer Licenses</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400 uppercase">
              <tr><th className="p-2">Key</th><th className="p-2">Customer</th><th className="p-2">Plan</th><th className="p-2">Amount</th><th className="p-2">Status</th><th className="p-2 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {(dash?.licenses || []).map((lic: any) => (
                <tr key={lic.id}>
                  <td className="p-2 font-mono font-bold text-cyan-300">{lic.license_key}</td>
                  <td className="p-2"><div>{lic.organization_name}</div><div className="text-[10px] text-slate-400">{lic.buyer_name} ({lic.buyer_email})</div></td>
                  <td className="p-2">{lic.plan_name}</td>
                  <td className="p-2 font-mono">₹{Number(lic.amount_paid_inr).toLocaleString("en-IN")}</td>
                  <td className="p-2 uppercase">{lic.status} ({lic.days_remaining}d)</td>
                  <td className="p-2 text-right">
                    <button
                      onClick={async () => {
                        await fetch(`/api/vendor/licenses/${lic.id}/toggle`, { method: "PATCH", headers: { Authorization: `Bearer ${token}` } });
                        loadDash(token);
                      }}
                      className="rounded border border-white/20 px-2.5 py-1 text-xs"
                    >
                      {lic.status === "active" ? "Revoke" : "Reactivate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
