import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { KeyRound, Shield } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Button, Card, Input } from "@/components/ui/Primitives";

export function TeamRegisterPage() {
  const { push } = useToastStore();
  const { fetchMe } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [form, setForm] = useState({
    pass_code: searchParams.get("pass_code") || "",
    activation_token: searchParams.get("activation_token") || "",
    password: "",
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const code = searchParams.get("pass_code");
    const tok = searchParams.get("activation_token");
    if (code || tok) {
      setForm((prev) => ({
        ...prev,
        pass_code: code ?? prev.pass_code,
        activation_token: tok ?? prev.activation_token,
      }));
    }
  }, [searchParams]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<any>("/teams/bidder-passes/activate", {
        method: "POST",
        body: JSON.stringify(form),
      });
      window.localStorage?.setItem("cricpulse_token", res.access_token);
      await fetchMe();
      push({ title: "Team Bidder Pass Activated!", description: `Welcome, ${res.team_name} (Bidder #${res.bidder_number})`, variant: "success" });
      navigate("/team");
    } catch (err: any) {
      push({ title: "Activation Failed", description: err.message, variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-8 space-y-5">
      <Card className="p-5 border-sky-500/30 bg-sky-500/10 text-xs text-sky-200 flex items-start gap-3">
        <Shield className="h-5 w-5 shrink-0 text-sky-400 mt-0.5" />
        <div>
          <strong>Desk-Based Team Registration:</strong> Franchises are registered directly at the tournament desk by authorised
          organisers. Once your team is approved, enter your issued Pass Code and Activation Token below to activate your bidder login.
        </div>
      </Card>

      <Card glow className="p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary">
              Activate Team Bidder Pass
            </h1>
            <p className="text-xs text-theme-muted">Set your personal bidding password securely</p>
          </div>
        </div>

        <form onSubmit={handleActivate} className="space-y-4">
          <Input
            placeholder="Pass Code (e.g. BP-RS-0101-ABCD)"
            value={form.pass_code}
            onChange={(e) => setForm({ ...form, pass_code: e.target.value })}
            required
          />
          <Input
            placeholder="One-Time Activation Token"
            value={form.activation_token}
            onChange={(e) => setForm({ ...form, activation_token: e.target.value })}
            required
          />
          <Input
            type="password"
            placeholder="Choose Personal Password (min 8 chars)"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            minLength={8}
            required
          />
          <Button type="submit" variant="gold" className="w-full" disabled={busy}>
            {busy ? "Activating..." : "Activate Bidder Access"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
