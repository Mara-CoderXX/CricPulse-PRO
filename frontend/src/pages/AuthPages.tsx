import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound, LogIn, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input } from "@/components/ui/Primitives";
import type { User } from "@/types";

const DEMO_ACCOUNTS = [
  { label: "Super Admin", id: "superadmin" },
  { label: "Tournament Admin", id: "tadmin" },
  { label: "Auctioneer", id: "auctioneer" },
  { label: "Auction Operator", id: "operator" },
  { label: "Registration Mgr", id: "registrar" },
  { label: "Broadcast Operator", id: "broadcast" },
  { label: "Team Owner (RS)", id: "owner_rs" },
  { label: "Team Bidder (RS)", id: "bidder_rs" },
  { label: "Team Bidder (DT)", id: "bidder_dt" },
  { label: "Player", id: "player1" },
];

export function LoginPage() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const { setSession } = useAuthStore();
  const { push } = useToastStore();
  const navigate = useNavigate();

  const routeForRole = (role: string) => {
    if (["super_admin", "tournament_admin", "registration_manager"].includes(role)) return "/admin";
    if (["auctioneer", "auction_operator"].includes(role)) return "/auction/operator";
    if (["team_owner", "team_bidder"].includes(role)) return "/team";
    if (role === "broadcast_operator") return "/broadcast";
    if (role === "player") return "/player";
    return "/";
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; user: User }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      });
      setSession(res.access_token, res.user);
      push({ title: `Welcome, ${res.user.full_name}`, description: res.user.role_display_name, variant: "success" });
      navigate(routeForRole(res.user.role_name));
    } catch (err: any) {
      push({ title: "Login Failed", description: err.message, variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-4xl gap-6 py-8 lg:grid-cols-2">
      <Card glow className="p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400">
            <LogIn className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-white">
              Sign In to CricPulse
            </h1>
            <p className="text-xs text-slate-400">Role-authenticated access to auction &amp; portals</p>
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Email or Username
            </label>
            <Input
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g. auctioneer or owner@team.com"
              required
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Password
            </label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading}>
            {loading ? "Authenticating..." : "Sign In"}
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
          <Link to="/forgot-password" className="text-cyan-400 hover:underline">
            Forgot / Reset Password?
          </Link>
          <div className="flex gap-3">
            <Link to="/register/team" className="hover:text-white">Register Team</Link>
            <Link to="/register/player" className="hover:text-white">Register Player</Link>
          </div>
        </div>
      </Card>

      <Card className="p-6">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-purple-400" />
          <h2 className="font-display text-lg font-bold uppercase tracking-wider text-white">
            Quick Demo Role Switcher
          </h2>
        </div>
        <p className="mb-4 text-xs text-slate-400">
          Click any seeded tournament role below to auto-fill credentials (password:{" "}
          <code className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300">Cricket@2026</code>).
        </p>
        <div className="grid grid-cols-2 gap-2">
          {DEMO_ACCOUNTS.map((acc) => (
            <button
              key={acc.id}
              type="button"
              onClick={() => {
                setIdentifier(acc.id);
                setPassword("Cricket@2026");
              }}
              className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-left text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/50 hover:bg-slate-900"
            >
              <div className="font-semibold text-white">{acc.label}</div>
              <div className="font-mono text-[10px] text-cyan-400">@{acc.id}</div>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const { push } = useToastStore();
  const navigate = useNavigate();

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string; reset_token?: string }>("/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      if (res.reset_token) setToken(res.reset_token);
      push({ title: "Reset Token Ready", description: res.message, variant: "info" });
      setStep(2);
    } catch (err: any) {
      push({ title: "Error", description: err.message, variant: "error" });
    }
  };

  const confirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      push({ title: "Password Updated", description: "You can now sign in with your new password.", variant: "success" });
      navigate("/login");
    } catch (err: any) {
      push({ title: "Reset Failed", description: err.message, variant: "error" });
    }
  };

  return (
    <div className="mx-auto max-w-md py-10">
      <Card glow className="p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-3">
          <KeyRound className="h-6 w-6 text-amber-400" />
          <h1 className="font-display text-2xl font-bold uppercase text-white">Password Reset</h1>
        </div>
        {step === 1 ? (
          <form onSubmit={requestReset} className="space-y-4">
            <Input
              type="email"
              placeholder="Enter registered email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Button type="submit" className="w-full">Generate Reset Token</Button>
          </form>
        ) : (
          <form onSubmit={confirmReset} className="space-y-4">
            <Input
              placeholder="Reset Token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />
            <Input
              type="password"
              placeholder="New Password (min 6 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <Button type="submit" variant="gold" className="w-full">Confirm Password Reset</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
