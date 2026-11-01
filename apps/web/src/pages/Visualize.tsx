import { useState } from "react";
import { CategoryDonut, CategoryTreemap, Heatmap, PaymentBars, PriorityBars, SankeyChart, TrendChart } from "../components/charts";
import { Card, Empty, MonthNav, Skeleton, useMonth, cx } from "../components/ui";
import { inr } from "../lib/format";
import { useSankey, useSummary, useTrend } from "../lib/hooks";

const TABS = [
  { id: "weight", label: "Weight" }, { id: "priority", label: "Priority" }, { id: "flow", label: "Money flow" },
  { id: "calendar", label: "Calendar" }, { id: "trend", label: "Trend" }, { id: "payments", label: "Payments" },
] as const;

export default function Visualize() {
  const { month } = useMonth();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("weight");
  const { data: s, isLoading } = useSummary(month);
  const { data: t } = useTrend(12);
  const { data: k } = useSankey(month);
  const empty = s && s.transaction_count === 0 && tab !== "trend";

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Where it goes</h1>
        <MonthNav />
      </header>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)} className={cx("shrink-0 rounded-2xl px-4 py-2 text-sm transition", tab === x.id ? "bg-brand text-ink font-semibold" : "bg-surface text-muted hover:text-text")}>{x.label}</button>
        ))}
      </div>
      {isLoading || !s ? <Skeleton className="h-96" /> : empty ? <Card><Empty title="No spends in this month" hint="Pick another month or add some spends." /></Card> : (
        <>
          {tab === "weight" && (
            <div className="grid lg:grid-cols-2 gap-5">
              <Card><h2 className="font-display text-lg mb-1">Share of spend</h2><CategoryDonut rows={s.by_category} /></Card>
              <Card><h2 className="font-display text-lg mb-1">Biggest blocks</h2><CategoryTreemap rows={s.by_category} /></Card>
            </div>
          )}
          {tab === "priority" && (
            <div className="grid lg:grid-cols-2 gap-5">
              <Card><h2 className="font-display text-lg mb-1">By priority</h2><PriorityBars s={s} /><p className="text-sm text-muted mt-2">Critical spends are never cut by the optimiser; low ones go first.</p></Card>
              <Card>
                <h2 className="font-display text-lg mb-3">What sits in each</h2>
                {["critical", "high", "medium", "low"].map((p) => {
                  const cats = s.by_category.filter((c) => c.priority === p);
                  return cats.length ? <div key={p} className="mb-3 text-sm"><b className="capitalize">{p}</b><p className="text-muted">{cats.map((c) => `${c.category} ${inr(c.amount)}`).join(" · ")}</p></div> : null;
                })}
              </Card>
            </div>
          )}
          {tab === "flow" && <Card><h2 className="font-display text-lg mb-1">Income to spends to savings</h2>{k && k.links.length ? <SankeyChart nodes={k.nodes} links={k.links} /> : <Empty title="Add your income to see the flow" />}{k && k.deficit > 0 && <p className="text-sm text-critical">You spent {inr(k.deficit)} more than your income this month.</p>}</Card>}
          {tab === "calendar" && <Card className="max-w-xl"><h2 className="font-display text-lg mb-3">Daily spending</h2><Heatmap daily={s.daily} month={month} /></Card>}
          {tab === "trend" && <Card><h2 className="font-display text-lg mb-2">Income, spend and forecast</h2>{t ? <TrendChart t={t} /> : <Skeleton className="h-64" />}</Card>}
          {tab === "payments" && <Card><h2 className="font-display text-lg mb-2">How you paid</h2><PaymentBars s={s} /></Card>}
        </>
      )}
    </div>
  );
}
