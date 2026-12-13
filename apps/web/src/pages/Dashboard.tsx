import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Plus, Repeat } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { PriorityRing, TrendChart } from "../components/charts";
import { Shortcuts } from "../components/Shortcuts";
import { TxForm } from "../components/TxForm";
import { Btn, Card, Empty, MonthNav, MonthNavCompact, PriorityBadge, Skeleton, useMonth, useToast } from "../components/ui";
import { api } from "../lib/api";
import { inr, pct, dayLabel } from "../lib/format";
import { useSummary, useTrend } from "../lib/hooks";
import { PRIORITY_COLOR, Priority } from "../lib/types";

export default function Dashboard() {
  const { month } = useMonth();
  const { data: s, isLoading } = useSummary(month);
  const { data: t } = useTrend(6);
  const [adding, setAdding] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();

  async function confirmAll() {
    const r = await api.post<{ confirmed: number }>(`/transactions/confirm-pending?month=${month}`);
    toast(`${r.confirmed} recurring payment${r.confirmed === 1 ? "" : "s"} confirmed`);
    qc.invalidateQueries();
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 max-md:flex-col max-md:items-start max-md:gap-1">
        <h1 className="font-display text-3xl font-semibold max-md:text-[26px] max-md:leading-[30px]">Your month</h1>
        <div className="md:hidden"><MonthNavCompact /></div>
        <div className="hidden md:flex items-center gap-2"><MonthNav /><span className="inline-flex"><Btn onClick={() => setAdding(true)}><Plus size={18} /> Add spend</Btn></span></div>
      </header>
      <Shortcuts />

      {isLoading || !s ? (
        <div className="grid md:grid-cols-2 gap-5"><Skeleton className="h-96" /><Skeleton className="h-96" /></div>
      ) : (
        <>
          {s.pending_count > 0 && (
            <Card className="flex flex-wrap items-center gap-3 !p-4 border-high/40 max-md:hidden">
              <Repeat className="text-high" size={20} />
              <p className="flex-1 text-sm min-w-48">{(() => {
                const review = s.pending_review_count ?? 0, recurring = s.pending_count - review;
                const parts = [recurring > 0 && `${recurring} recurring payment${recurring > 1 ? "s" : ""} carried over from last month`,
                  review > 0 && `${review} captured payment${review > 1 ? "s" : ""} to check`].filter(Boolean);
                return <><b>{parts.join(" and ")}</b> ({inr(s.pending_total)}). They count once you confirm them.</>;
              })()}</p>
              <Link to="/transactions?status=pending"><Btn variant="soft">Review</Btn></Link>
              <Btn onClick={confirmAll}>Confirm all</Btn>
            </Card>
          )}
          {s.pending_count > 0 && (
            <div className="md:hidden flex items-center gap-2.5 rounded-2xl px-3 py-2.5 bg-high/10 border border-high/40">
              <Repeat size={20} className="text-high shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0 text-[13px] leading-[17px]"><b>{s.pending_count} payment{s.pending_count > 1 ? "s" : ""} to check</b><br /><span className="text-muted">{inr(s.pending_total)}</span></span>
              <button type="button" onClick={confirmAll} className="h-9 px-2.5 rounded-xl border border-high/50 text-high text-[13px] font-semibold">Confirm all</button>
              <Link to="/transactions?status=pending" className="h-9 px-3.5 rounded-xl bg-high text-[#2a1a00] text-[13px] font-bold grid place-items-center">Review</Link>
            </div>
          )}

          {s.transaction_count === 0 ? (
            <Card><Empty title="No spends in this month yet" hint="Add one by hand, import your existing budget file, or (on Android) let UPI payments log themselves." action={<div className="flex gap-2 justify-center"><Btn onClick={() => setAdding(true)}>Add spend</Btn><Link to="/import"><Btn variant="soft">Import a file</Btn></Link></div>} /></Card>
          ) : (
            <>
            <section className="md:hidden rounded-[20px] bg-surface border border-line p-4 space-y-3.5">
              <div className="flex items-center gap-4">
                <div className="w-[148px] shrink-0"><PriorityRing s={s} size={148} compact /></div>
                <ul className="flex-1 space-y-2 text-[13px]">
                  {s.by_priority.map((p) => (
                    <li key={p.name} className="flex justify-between"><span className="flex items-center gap-1.5 text-muted"><i className="size-2 rounded-full" style={{ background: PRIORITY_COLOR[p.name as Priority] }} />{p.name.charAt(0).toUpperCase() + p.name.slice(1)}</span><b className="num">{pct(p.share)}</b></li>
                  ))}
                </ul>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-raised px-2.5 py-2"><div className="text-[11px] text-muted">Income</div><b className="text-[15px] num">{inr(s.income)}</b></div>
                <div className="rounded-xl bg-raised px-2.5 py-2"><div className="text-[11px] text-muted">Saved</div><b className={`text-[15px] num ${s.savings >= 0 ? "text-low" : "text-critical"}`}>{inr(s.savings)}</b></div>
                <div className="rounded-xl bg-raised px-2.5 py-2"><div className="text-[11px] text-muted">Savings rate</div><b className="text-[15px] num">{pct(s.savings_rate)}</b></div>
              </div>
              {s.income_source === "none" && <p className="text-xs text-muted">No income yet: <Link to="/plan" className="text-brand">add it in Plan</Link>.</p>}
            </section>
            <section className="md:hidden rounded-[20px] bg-surface border border-line p-4 space-y-3">
              <h2 className="font-display text-lg font-semibold">Biggest categories</h2>
              {s.by_category.slice(0, 5).map((c) => (
                <div key={c.category} className="space-y-1.5 text-[13px]">
                  <div className="flex justify-between"><span>{c.category}</span><b className="num">{inr(c.amount)}</b></div>
                  <div className="h-1.5 rounded-full bg-raised"><div className="h-1.5 rounded-full" style={{ width: `${Math.max(c.share * 100, 2)}%`, background: PRIORITY_COLOR[c.priority] }} /></div>
                </div>
              ))}
            </section>
            <div className="grid lg:grid-cols-5 gap-5 max-md:hidden">
              <Card className="lg:col-span-2 flex flex-col items-center gap-4">
                <PriorityRing s={s} />
                <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs text-muted">
                  {s.by_priority.map((p) => <span key={p.name} className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: PRIORITY_COLOR[p.name as Priority] }} />{p.name} {pct(p.share)}</span>)}
                </div>
              </Card>
              <div className="lg:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-3 content-start">
                <Stat label="Income" value={inr(s.income)} sub={s.income_source === "none" ? "Add it in Plan" : undefined} />
                <Stat label="Saved so far" value={inr(s.savings)} tone={s.savings >= 0 ? "text-low" : "text-critical"} />
                <Stat label="Savings rate" value={pct(s.savings_rate)} />
                <Card className="col-span-2 sm:col-span-3">
                  <h2 className="font-display text-lg mb-3">Biggest categories</h2>
                  <ul className="space-y-3">
                    {s.by_category.slice(0, 5).map((c) => (
                      <li key={c.category}>
                        <div className="flex items-center justify-between text-sm mb-1.5"><span className="flex items-center gap-2">{c.category}<PriorityBadge p={c.priority} /></span><span className="num">{inr(c.amount)}</span></div>
                        <div className="h-2 rounded-full bg-raised"><div className="h-2 rounded-full" style={{ width: `${Math.max(c.share * 100, 2)}%`, background: PRIORITY_COLOR[c.priority] }} /></div>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            </div>
            </>
          )}

          {t && t.months.some((m) => m.expense > 0) && (
            <Card>
              <div className="flex items-baseline justify-between mb-2"><h2 className="font-display text-lg">Last 6 months</h2><span className="text-sm text-muted">Next month estimate: <b className="text-high num">{inr(t.forecast.expense)}</b></span></div>
              <TrendChart t={t} />
            </Card>
          )}

          <div className="grid md:grid-cols-2 gap-5">
            {s.budget_vs_actual.length > 0 && (
              <Card>
                <h2 className="font-display text-lg mb-3">Against your budget</h2>
                <ul className="space-y-3">
                  {s.budget_vs_actual.slice(0, 8).map((b) => {
                    const over = (b.used_pct ?? 0) > 1;
                    return (
                      <li key={b.category} className="text-sm">
                        <div className="flex justify-between mb-1.5"><span>{b.category}</span><span className={`num ${over ? "text-critical" : "text-muted"}`}>{inr(b.actual)} / {inr(b.limit)}</span></div>
                        <div className="h-2 rounded-full bg-raised"><div className="h-2 rounded-full" style={{ width: `${Math.min((b.used_pct ?? 0) * 100, 100)}%`, background: over ? "#ff5d73" : "#5eeaa8" }} /></div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
            {s.anomalies.length > 0 && (
              <Card>
                <h2 className="font-display text-lg mb-3 flex items-center gap-2"><AlertTriangle size={18} className="text-high" /> Unusually large spends</h2>
                <ul className="space-y-2.5 text-sm">
                  {s.anomalies.slice(0, 5).map((a) => <li key={a.id} className="flex justify-between gap-3"><span>{a.category} · {dayLabel(a.date)}</span><span className="num text-high">{inr(a.amount)} <span className="text-muted">vs usual {inr(a.typical)}</span></span></li>)}
                </ul>
              </Card>
            )}
          </div>
        </>
      )}
      {adding && <TxForm onClose={() => setAdding(false)} />}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <Card className="!p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={`font-display text-2xl font-semibold num mt-1 ${tone ?? ""}`}>{value}</p>
      {sub && <p className="text-xs text-muted mt-1">{sub}</p>}
    </Card>
  );
}
