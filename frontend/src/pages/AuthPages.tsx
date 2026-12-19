import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, LogIn, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input } from "@/components/ui/Primitives";
import type { User } from "@/types";

const DEMO_ACCOUNTS = [
  { label: "Super Admin", id: "superadmin", desc: "Full control, Billing & Guide" },
  { label: "Operator", id: "operator", desc: "Auction, Approvals & OBS" },
  { label: "Team Owner (RS)", id: "owner_rs", desc: "Franchise & Sub-Bidders" },
  { label: "Team Bidder (RS)", id: "bidder_rs", desc: "Live Bidding Pad" },
  { label: "Team Bidder (DT)", id: "bidder_dt", desc: "Live Bidding Pad" },
  { label: "Player", id: "player1", desc: "Profile & Auction Result" },
  { label: "Viewer", id: "viewer", desc: "Public Live Watch" },
];

export function LoginPage() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const { setSession } = useAuthStore();
  const { push } = useToastStore();
  const navigate = useNavigate();

  const { data: pubCfg } = useQuery({
    queryKey: ["public-config"],
    queryFn: () => apiFetch<{ demo_mode?: boolean; google_oauth_enabled?: boolean }>("/system/public-config"),
  });
  const showDemoSwitcher = pubCfg ? Boolean(pubCfg.demo_mode) : true;
  const googleOAuthEnabled = Boolean(pubCfg?.google_oauth_enabled);

  const routeForRole = (role: string) => {
    if (role === "super_admin" || role === "org_admin") return "/admin";
    if (role === "operator" || role === "auction_operator" || role === "auctioneer") return "/auction/operator";
    if (role === "registration_manager") return "/bidding/players";
    if (role === "scorer") return "/matches";
    if (role === "broadcast_operator") return "/broadcast";
    if (role === "team") return "/team";
    if (role === "player") return "/player";
    return "/";
  };

  useEffect(() => {
    const oauthStatus = searchParams.get("oauth");
    const oauthErr = searchParams.get("oauth_error");
    if (oauthErr) {
      push({ title: "Google Sign-In Failed", description: oauthErr.replace(/_/g, " "), variant: "error" });
      searchParams.delete("oauth_error");
      setSearchParams(searchParams, { replace: true });
      return;
    }
    if (oauthStatus === "success") {
      setLoading(true);
      apiFetch<{ access_token: string; refresh_token?: string; user: User }>("/auth/refresh", { method: "POST" })
        .then((res) => {
          setSession(res.access_token, res.user, res.refresh_token);
          push({ title: `Welcome, ${res.user.full_name}`, description: "Signed in with Google", variant: "success" });
          if (
            res.user.onboarding_completed === false &&
            ["super_admin", "org_admin", "tournament_admin", "operator"].includes(res.user.role_name)
          ) {
            navigate("/onboarding", { replace: true });
          } else {
            navigate(routeForRole(res.user.role_name), { replace: true });
          }
        })
        .catch((err: any) => {
          push({ title: "Google Session Error", description: err.message, variant: "error" });
        })
        .finally(() => setLoading(false));
    }
  }, [searchParams]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; refresh_token?: string; user: User }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      });
      setSession(res.access_token, res.user, res.refresh_token);
      push({ title: `Welcome, ${res.user.full_name}`, description: res.user.role_display_name, variant: "success" });
      if (
        res.user.onboarding_completed === false &&
        ["super_admin", "org_admin", "tournament_admin", "operator"].includes(res.user.role_name)
      ) {
        navigate("/onboarding", { replace: true });
      } else {
        navigate(routeForRole(res.user.role_name), { replace: true });
      }
    } catch (err: any) {
      push({ title: "Login Failed", description: err.message, variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`mx-auto grid w-full ${showDemoSwitcher ? "max-w-5xl lg:grid-cols-2" : "max-w-md"} gap-6 py-8 items-start`}>
      <Card glow className="p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500">
            <LogIn className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary">
              Sign In to CricPulse Pro
            </h1>
            <p className="text-xs text-theme-muted">Tournament operations, live auctions, and match scoring</p>
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-theme-secondary">
              Email or Username
            </label>
            <Input
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g. operator or owner@team.com"
              required
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-theme-secondary">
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

        {googleOAuthEnabled && (
          <div className="mt-4 space-y-3">
            <div className="relative flex items-center justify-center text-[11px] uppercase tracking-wider text-theme-muted">
              <span className="border-t border-[var(--border-color)] flex-1" />
              <span className="px-3">or</span>
              <span className="border-t border-[var(--border-color)] flex-1" />
            </div>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              disabled={loading}
              onClick={() => {
                window.location.href = "/api/auth/oauth/google/start";
              }}
            >
              Continue with Google
            </Button>
          </div>
        )}

        <div className="mt-4 flex items-center justify-between text-xs text-theme-muted">
          <Link to="/forgot-password" className="text-sky-500 hover:underline">
            Forgot / Reset Password?
          </Link>
          <div className="flex gap-3">
            <Link to="/register/team" className="hover:text-theme-primary">Register Team</Link>
            <Link to="/register/player" className="hover:text-theme-primary">Register Player</Link>
          </div>
        </div>
      </Card>

      {showDemoSwitcher && (
        <Card className="p-6">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-purple-500" />
            <h2 className="font-display text-lg font-bold uppercase tracking-wider text-theme-primary">
              Quick Demo Role Switcher
            </h2>
          </div>
          <p className="mb-4 text-xs text-theme-muted">
            Click any seeded role below to fill credentials (password:{" "}
            <code className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-sky-600 dark:text-cyan-300">Cricket@2026</code>).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  setIdentifier(acc.id);
                  setPassword("Cricket@2026");
                }}
                className="surface-inset rounded-lg px-3 py-2.5 text-left text-xs transition-colors hover:border-sky-500/60"
              >
                <div className="font-semibold text-theme-primary">{acc.label}</div>
                <div className="text-[11px] text-theme-muted">{acc.desc}</div>
                <div className="mt-0.5 font-mono text-[10px] text-sky-500">@{acc.id}</div>
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

export function ForgotPasswordPage() {
  const [searchParams] = useSearchParams();
  const initialToken = searchParams.get("token") || "";
  const [email, setEmail] = useState("");
  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<1 | 2>(initialToken ? 2 : 1);
  const { push } = useToastStore();
  const navigate = useNavigate();

  useEffect(() => {
    const qTok = searchParams.get("token");
    if (qTok) {
      setToken(qTok);
      setStep(2);
    }
  }, [searchParams]);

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
    <div className="mx-auto w-full max-w-md py-10">
      <Card glow className="p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-3">
          <KeyRound className="h-6 w-6 text-amber-500" />
          <h1 className="font-display text-2xl font-bold uppercase text-theme-primary">Password Reset</h1>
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
            <Input placeholder="Reset Token" value={token} onChange={(e) => setToken(e.target.value)} required />
            <Input type="password" placeholder="New Password (min 6 chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
            <Button type="submit" variant="gold" className="w-full">Confirm Password Reset</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
