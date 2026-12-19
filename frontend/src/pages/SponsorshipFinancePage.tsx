import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, DollarSign, Lock, Megaphone } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useActiveTournament } from "@/lib/useActiveTournament";
import { formatINR } from "@/lib/utils";
import { useEntitlementStore } from "@/stores/useEntitlementStore";
import { useToastStore } from "@/stores/useToastStore";
import { Badge, Button, Card, Input } from "@/components/ui/Primitives";

export function SponsorshipFinancePage() {
  const { hasFeature } = useEntitlementStore();
  const { push } = useToastStore();

  const hasSponsor = hasFeature("sponsor_manager");
  const hasFinance = hasFeature("financial_suite");
  const { tournamentId } = useActiveTournament(hasSponsor || hasFinance);

  const { data: sponsors = [], refetch: refetchSponsors } = useQuery({
    queryKey: ["sponsors", tournamentId],
    queryFn: () => apiFetch<any[]>(`/tournaments/${tournamentId}/sponsors`),
    enabled: hasSponsor && !!tournamentId,
  });

  const { data: finance, refetch: refetchFinance } = useQuery({
    queryKey: ["finance", tournamentId],
    queryFn: () => apiFetch<any>(`/tournaments/${tournamentId}/finance`),
    enabled: hasFinance && !!tournamentId,
  });

  const [spForm, setSpForm] = useState({ name: "", tier: "associate", amount_inr: 25000 });
  const [finForm, setFinForm] = useState({
    entry_type: "income",
    category: "registration_fee",
    description: "",
    amount_inr: 5000,
  });

  const handleAddSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/tournaments/${tournamentId}/sponsors`, {
        method: "POST",
        body: JSON.stringify(spForm),
      });
      setSpForm({ name: "", tier: "associate", amount_inr: 25000 });
      push({ title: "Sponsor added", variant: "success" });
      refetchSponsors();
      if (hasFinance) refetchFinance();
    } catch (err: any) {
      push({ title: "Failed", description: err.message, variant: "error" });
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/tournaments/${tournamentId}/finance`, {
        method: "POST",
        body: JSON.stringify(finForm),
      });
      setFinForm({ entry_type: "income", category: "registration_fee", description: "", amount_inr: 5000 });
      push({ title: "Financial entry recorded", variant: "success" });
      refetchFinance();
    } catch (err: any) {
      push({ title: "Failed", description: err.message, variant: "error" });
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-theme-primary flex items-center gap-2">
        <Briefcase className="h-6 w-6 text-sky-400" /> Sponsorship &amp; Financial Operations
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sponsorship Section */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-amber-400" /> Sponsor Manager
            </h2>
            <Badge variant={hasSponsor ? "sold" : "unsold"}>{hasSponsor ? "Active" : "Locked"}</Badge>
          </div>
          {!hasSponsor ? (
            <div className="text-xs text-theme-muted flex items-center gap-2 py-4">
              <Lock className="h-4 w-4 text-amber-400" /> Requires Sponsor Manager add-on or Professional Edition.
            </div>
          ) : (
            <>
              <form onSubmit={handleAddSponsor} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  placeholder="Sponsor name"
                  value={spForm.name}
                  onChange={(e) => setSpForm({ ...spForm, name: e.target.value })}
                  required
                />
                <select
                  className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2 text-xs text-theme-primary"
                  value={spForm.tier}
                  onChange={(e) => setSpForm({ ...spForm, tier: e.target.value })}
                >
                  <option value="title">Title</option>
                  <option value="powered_by">Powered By</option>
                  <option value="associate">Associate</option>
                  <option value="kit">Kit</option>
                </select>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    placeholder="Amount INR"
                    value={spForm.amount_inr}
                    onChange={(e) => setSpForm({ ...spForm, amount_inr: Number(e.target.value) })}
                  />
                  <Button type="submit" size="sm" variant="primary">
                    Add
                  </Button>
                </div>
              </form>
              <div className="space-y-2">
                {sponsors.map((sp: any) => (
                  <div key={sp.id} className="flex items-center justify-between rounded-lg border border-[var(--border-color)] p-2.5 text-xs">
                    <div>
                      <span className="font-bold text-theme-primary">{sp.name}</span>{" "}
                      <span className="uppercase text-theme-muted">({sp.tier})</span>
                    </div>
                    <div className="font-mono font-bold text-amber-400">{formatINR(sp.amount_inr)}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>

        {/* Financial Suite Section */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold uppercase text-theme-primary flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-emerald-400" /> Tournament Financial Suite
            </h2>
            <Badge variant={hasFinance ? "sold" : "unsold"}>{hasFinance ? "Active" : "Locked"}</Badge>
          </div>
          {!hasFinance ? (
            <div className="text-xs text-theme-muted flex items-center gap-2 py-4">
              <Lock className="h-4 w-4 text-amber-400" /> Requires Financial Suite add-on or Professional Edition.
            </div>
          ) : (
            <>
              {finance?.summary && (
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg border border-[var(--border-color)] p-2">
                    <div className="text-theme-muted">Income</div>
                    <div className="font-mono font-bold text-emerald-400">{formatINR(finance.summary.total_income_inr)}</div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-color)] p-2">
                    <div className="text-theme-muted">Expense</div>
                    <div className="font-mono font-bold text-rose-400">{formatINR(finance.summary.total_expense_inr)}</div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-color)] p-2">
                    <div className="text-theme-muted">Net Balance</div>
                    <div className="font-mono font-bold text-sky-400">{formatINR(finance.summary.net_balance_inr)}</div>
                  </div>
                </div>
              )}
              <form onSubmit={handleAddEntry} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface-2)] px-2 py-2 text-xs text-theme-primary"
                  value={finForm.entry_type}
                  onChange={(e) => setFinForm({ ...finForm, entry_type: e.target.value })}
                >
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
                <Input
                  type="number"
                  placeholder="Amount INR"
                  value={finForm.amount_inr}
                  onChange={(e) => setFinForm({ ...finForm, amount_inr: Number(e.target.value) })}
                />
                <Input
                  placeholder="Description"
                  value={finForm.description}
                  onChange={(e) => setFinForm({ ...finForm, description: e.target.value })}
                  required
                />
                <Button type="submit" size="sm" variant="primary">
                  Record Entry
                </Button>
              </form>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {(finance?.entries || []).map((e: any) => (
                  <div key={e.id} className="flex justify-between rounded-lg border border-[var(--border-color)] p-2 text-xs">
                    <div>
                      <span className="font-semibold text-theme-primary">{e.description}</span>
                      <div className="text-[10px] text-theme-muted uppercase">{e.category}</div>
                    </div>
                    <div className={`font-mono font-bold ${e.entry_type === "income" ? "text-emerald-400" : "text-rose-400"}`}>
                      {e.entry_type === "income" ? "+" : "-"}{formatINR(e.amount_inr)}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
