import { useQueryClient } from "@tanstack/react-query";
import { Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Btn, Card, Empty, Field, Input, MonthNav, PriorityBadge, Select, Skeleton, useMonth, useToast } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { currentMonth, inr, monthLabel, pct } from "../lib/format";
import { useCategories, useOptimize, usePlanState } from "../lib/hooks";
import { PRIORITIES, PRIORITY_COLOR, Priority } from "../lib/types";

export default function Plan() {
  const { month } = useMonth();
  const { data: st } = usePlanState(month);
  const cats = useCategories();
  const [run, setRun] = useState(false);
  const opt = useOptimize(month, run);
  const qc = useQueryClient();
  const toast = useToast();
  const [income, setIncome] = useState("");
  const [goal, setGoal] = useState({ name: "", target: "", months: "6" });
  const [budget, setBudget] = useState({ category: "", limit: "" });
  const refresh = () => qc.invalidateQueries();
  const guard = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast(ok); refresh(); } catch (e) { toast(e instanceof ApiError ? (e.errors?.[0]?.message ?? e.message) : "Failed", "err"); }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Plan</h1><MonthNav />
      </header>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="space-y-3">
          <h2 className="font-display text-lg">Monthly income</h2>
          <p className="text-sm text-muted">{st?.income ? <>Using <b className="text-text num">{inr(st.income)}</b> for {monthLabel(month)} ({st.income_source.replace("_", " ")}).</> : "Enter your take-home salary so we can work out what's left to save."}</p>
          <div className="flex gap-2">
            <Input type="number" inputMode="decimal" placeholder="e.g. 85000" value={income} onChange={(e) => setIncome(e.target.value)} aria-label="Monthly income" />
            <Btn disabled={!(Number(income) >= 0) || income === ""} onClick={() => guard(() => api.put("/plan/income", { month, amount: Number(income) }), "Income saved")}>Save</Btn>
          </div>
          <p className="text-xs text-muted">Applies to {monthLabel(month)} and carries forward until you change it.</p>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-display text-lg">Savings goals</h2>
          {st?.goals.length ? st.goals.map((g) => (
            <div key={g.id} className="rounded-2xl bg-ink/50 p-3.5 space-y-2">
              <div className="flex items-center justify-between"><b>{g.name}</b><button aria-label={`Delete ${g.name}`} className="text-muted hover:text-critical" onClick={() => guard(() => api.del(`/plan/goals/${g.id}`), "Goal removed")}><Trash2 size={16} /></button></div>
              <div className="h-2 rounded-full bg-raised"><div className="h-2 rounded-full bg-low" style={{ width: `${Math.min(g.progress * 100, 100)}%` }} /></div>
              <p className="text-sm text-muted num">{inr(g.saved_so_far)} of {inr(g.target_amount)} · save <b className="text-text">{inr(g.monthly_required)}</b>/month · until {monthLabel(g.end_month, true)}</p>
              <label className="flex items-center gap-2 text-xs text-muted">Saved so far
                <Input className="!py-1.5 max-w-36" type="number" defaultValue={g.saved_so_far} onBlur={(e) => Number(e.target.value) !== g.saved_so_far && guard(() => api.put(`/plan/goals/${g.id}`, { name: g.name, target_amount: g.target_amount, months: g.months, start_month: g.start_month, saved_so_far: Number(e.target.value) }), "Updated")} />
              </label>
            </div>
          )) : <p className="text-sm text-muted">No goals yet. Try “Emergency fund: ₹1,20,000 in 6 months”.</p>}
          <div className="grid grid-cols-5 gap-2">
            <Input className="col-span-5 sm:col-span-2" placeholder="Goal name" value={goal.name} onChange={(e) => setGoal({ ...goal, name: e.target.value })} aria-label="Goal name" />
            <Input className="col-span-3 sm:col-span-2" type="number" placeholder="Amount ₹" value={goal.target} onChange={(e) => setGoal({ ...goal, target: e.target.value })} aria-label="Goal amount" />
            <Input className="col-span-2 sm:col-span-1" type="number" min="1" placeholder="Months" value={goal.months} onChange={(e) => setGoal({ ...goal, months: e.target.value })} aria-label="Months" />
          </div>
          <Btn variant="soft" disabled={!goal.name || !(Number(goal.target) > 0) || !(Number(goal.months) >= 1)}
            onClick={() => guard(async () => { await api.post("/plan/goals", { name: goal.name, target_amount: Number(goal.target), months: Number(goal.months), start_month: month < currentMonth() ? currentMonth() : month }); setGoal({ name: "", target: "", months: "6" }); }, "Goal added")}>Add goal</Btn>
        </Card>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-display text-lg">Budget optimiser</h2><p className="text-sm text-muted">Finds the smallest cuts, starting with low-priority spends, that still reach this month's savings target. Critical spends are never touched.</p></div>
          <Btn onClick={() => { setRun(true); opt.refetch(); }}><Sparkles size={16} /> {run ? "Recalculate" : "Optimise this month"}</Btn>
        </div>
        {run && (opt.isFetching && !opt.data ? <Skeleton className="h-48" /> : opt.data && (
          <>
            <p className="rounded-2xl bg-brand/10 border border-brand/30 p-4 text-sm leading-relaxed">{opt.data.explanation}</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
              <Mini label="Savings target" v={inr(opt.data.target_savings)} /><Mini label="Planned spend" v={inr(opt.data.planned_spend)} />
              <Mini label="Total cuts" v={inr(opt.data.total_cut)} /><Mini label="Projected savings" v={inr(opt.data.projected_savings)} tone={opt.data.feasible ? "text-low" : "text-high"} />
            </div>
            {opt.data.suggested_months && <p className="text-sm text-high">At your projected pace, these goals would take about {opt.data.suggested_months} months.</p>}
            {opt.data.plan.length === 0 ? <Empty title="Nothing to optimise yet" hint="Add spends or import a budget file first." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-muted text-left"><tr><th className="py-2 font-normal">Category</th><th className="font-normal">Priority</th><th className="font-normal text-right">Typical</th><th className="font-normal text-right">Suggested</th><th className="font-normal text-right pl-4">Cut</th></tr></thead>
                  <tbody className="divide-y divide-line/40">
                    {opt.data.plan.map((p) => (
                      <tr key={p.category}><td className="py-2.5">{p.category}</td><td><PriorityBadge p={p.priority} /></td>
                        <td className="text-right num">{inr(p.baseline)}</td><td className="text-right num font-medium">{inr(p.recommended)}</td>
                        <td className="text-right num pl-4" style={{ color: p.cut ? PRIORITY_COLOR[p.priority] : undefined }}>{p.cut ? `-${inr(p.cut)} (${pct(p.cut_pct)})` : "–"}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ))}
      </Card>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="space-y-3">
          <h2 className="font-display text-lg">Priority by category</h2>
          <p className="text-sm text-muted">Set automatically from the category name. Change any and it applies to every spend in that category.</p>
          {!cats.data?.length ? <p className="text-sm text-muted">Categories appear here once you add spends.</p> : (
            <ul className="divide-y divide-line/40">
              {cats.data.map((c) => (
                <li key={c.category} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-sm">{c.category}{c.user_rule && <span className="ml-2 text-xs text-muted">(your rule)</span>}</span>
                  <Select className="!w-32 !py-1.5" value={c.priority} aria-label={`Priority for ${c.category}`} onChange={(e) => guard(() => api.put("/plan/priority-rules", { category: c.category, priority: e.target.value as Priority }), "Priority updated")}>
                    {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                  </Select>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="space-y-3">
          <h2 className="font-display text-lg">Category budgets</h2>
          {st?.budgets.length ? (
            <ul className="divide-y divide-line/40">{st.budgets.map((b) => (
              <li key={b.category} className="flex items-center justify-between py-2 text-sm"><span>{b.category}</span>
                <span className="flex items-center gap-3 num">{inr(b.monthly_limit)}<button aria-label={`Remove ${b.category}`} className="text-muted hover:text-critical" onClick={() => guard(() => api.del(`/plan/budgets/${encodeURIComponent(b.category)}`), "Removed")}><Trash2 size={15} /></button></span></li>
            ))}</ul>
          ) : <p className="text-sm text-muted">No limits yet. <Link className="text-brand underline" to="/import">Import your existing budget file</Link> or add one below.</p>}
          <div className="flex gap-2">
            <Input placeholder="Category" value={budget.category} onChange={(e) => setBudget({ ...budget, category: e.target.value })} aria-label="Budget category" />
            <Input type="number" placeholder="₹ / month" value={budget.limit} onChange={(e) => setBudget({ ...budget, limit: e.target.value })} aria-label="Monthly limit" />
            <Btn variant="soft" disabled={!budget.category || budget.limit === ""} onClick={() => guard(async () => { await api.put("/plan/budgets", { category: budget.category, monthly_limit: Number(budget.limit) }); setBudget({ category: "", limit: "" }); }, "Budget saved")}>Set</Btn>
          </div>
        </Card>
      </div>
    </div>
  );
}
const Mini = ({ label, v, tone }: { label: string; v: string; tone?: string }) => <div className="rounded-2xl bg-ink/50 p-3"><p className="text-muted text-xs">{label}</p><p className={`font-display text-lg num ${tone ?? ""}`}>{v}</p></div>;
