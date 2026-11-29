import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Repeat, Smartphone, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { TxForm } from "../components/TxForm";
import { Btn, Card, Empty, Input, Modal, MonthNav, PriorityBadge, Select, Skeleton, useMonth, useToast } from "../components/ui";
import { api, QueuedOffline } from "../lib/api";
import { dayLabel, inr } from "../lib/format";
import { useTxs } from "../lib/hooks";
import { REVIEW_LABEL, Tx } from "../lib/types";

export default function Transactions() {
  const { month } = useMonth();
  const [params] = useSearchParams();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [kind, setKind] = useState("");
  const [edit, setEdit] = useState<Tx | "new" | null>(null);
  const [confirming, setConfirming] = useState<Tx | null>(null);
  const qs = new URLSearchParams({ month, limit: "500", ...(q && { q }), ...(status && { status }), ...(kind && { kind }) }).toString();
  const { data, isLoading } = useTxs(qs);
  const qc = useQueryClient();
  const toast = useToast();

  const groups = useMemo(() => {
    const m = new Map<string, Tx[]>();
    data?.forEach((t) => m.set(t.date, [...(m.get(t.date) ?? []), t]));
    return [...m.entries()];
  }, [data]);

  async function remove(t: Tx) {
    if (!confirm(`Delete this ${inr(t.amount)} ${t.category} spend?`)) return;
    try { await api.write("DELETE", `/transactions/${t.id}`); toast("Deleted"); } catch (e) { if (e instanceof QueuedOffline) toast(e.message, "info"); }
    qc.invalidateQueries();
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Spends</h1>
        <div className="flex items-center gap-2"><MonthNav /><Btn onClick={() => setEdit("new")}><Plus size={18} /> Add</Btn></div>
      </header>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Input className="col-span-2" placeholder="Search notes or categories" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type"><option value="">Spends and income</option><option value="expense">Spends</option><option value="income">Income</option></Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option><option value="confirmed">Confirmed</option><option value="pending">Needs confirming</option></Select>
      </div>

      {isLoading ? <Skeleton className="h-64" /> : groups.length === 0 ? (
        <Card><Empty title="Nothing here" hint="No transactions match this month and filter." action={<Btn onClick={() => setEdit("new")}>Add a spend</Btn>} /></Card>
      ) : groups.map(([day, items]) => (
        <section key={day}>
          <h2 className="text-sm text-muted mb-2 px-1">{dayLabel(day)}</h2>
          <Card className="!p-0 divide-y divide-line/50 overflow-hidden">
            {items.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium truncate">{t.category}</span>
                    <PriorityBadge p={t.priority} />
                    {t.is_recurring && <Repeat size={13} className="text-muted" aria-label="Recurring" />}
                    {t.source === "upi" && <Smartphone size={13} className="text-muted" aria-label="Captured from UPI" />}
                    {t.category_source === "learned" && <span title="Category learned from your earlier choices" className="inline-flex"><Sparkles size={13} className="text-brand" aria-label="Category learned from your earlier choices" /></span>}
                    {t.status === "pending" && <span className="text-xs rounded-full bg-high/15 text-high px-2 py-0.5">{t.review_reason ? REVIEW_LABEL[t.review_reason] ?? "needs confirming" : "needs confirming"}</span>}
                  </div>
                  <p className="text-xs text-muted truncate">{[t.description, t.payment_method].filter(Boolean).join(" · ")}</p>
                </div>
                <span className={`num font-medium ${t.kind === "income" ? "text-low" : ""}`}>{t.kind === "income" ? "+" : ""}{inr(t.amount, true)}</span>
                {t.status === "pending" ? <Btn variant="soft" className="!py-1.5" onClick={() => setConfirming(t)}>Confirm</Btn> : null}
                <button className="p-2 text-muted hover:text-text" onClick={() => setEdit(t)} aria-label="Edit"><Pencil size={16} /></button>
                <button className="p-2 text-muted hover:text-critical" onClick={() => remove(t)} aria-label="Delete"><Trash2 size={16} /></button>
              </div>
            ))}
          </Card>
        </section>
      ))}
      {edit && <TxForm tx={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
      {confirming && <ConfirmModal tx={confirming} onClose={() => setConfirming(null)} />}
    </div>
  );
}

function ConfirmModal({ tx, onClose }: { tx: Tx; onClose: () => void }) {
  const [amount, setAmount] = useState(String(tx.amount));
  const qc = useQueryClient();
  const toast = useToast();
  async function go() {
    await api.post(`/transactions/${tx.id}/confirm`, { amount: Number(amount) });
    toast("Confirmed"); qc.invalidateQueries(); onClose();
  }
  return (
    <Modal title={`Confirm ${tx.category}`} onClose={onClose}>
      <p className="text-sm text-muted mb-4">Carried over from last month. Update the amount if it changed.</p>
      <Input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" />
      <div className="flex gap-3 mt-4"><Btn className="flex-1" onClick={go} disabled={!(Number(amount) > 0)}>Confirm {inr(Number(amount) || 0)}</Btn><Btn variant="soft" onClick={onClose}>Cancel</Btn></div>
    </Modal>
  );
}
