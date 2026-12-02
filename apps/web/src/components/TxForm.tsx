import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, ApiError, QueuedOffline } from "../lib/api";
import { todayISO, uuid } from "../lib/format";
import { useCategories } from "../lib/hooks";
import { PAYMENT_METHODS, PRIORITIES, Priority, Tx, TxInput } from "../lib/types";
import { Btn, Field, Input, Modal, Select, useToast } from "./ui";

const COMMON = ["Groceries", "Rent", "Food", "Transport", "Utilities", "Medical", "Education", "Shopping", "Entertainment", "Subscriptions", "Travel", "Investments", "Insurance", "Miscellaneous"];

export function TxForm({ tx, onClose }: { tx?: Tx; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const cats = useCategories();
  const [f, setF] = useState({
    kind: tx?.kind ?? "expense", amount: tx ? String(tx.amount) : "", category: tx?.category ?? "", payment_method: tx?.payment_method ?? "upi",
    description: tx?.description ?? "", date: tx?.date ?? todayISO(), is_recurring: tx?.is_recurring ?? false,
    priority: (tx?.priority_overridden ? tx.priority : "auto") as Priority | "auto", applyAll: false,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const suggested = cats.data?.find((c) => c.category.toLowerCase() === f.category.trim().toLowerCase())?.priority;

  async function save() {
    const amount = Number(f.amount);
    if (!(amount > 0)) return setErr("Enter an amount greater than 0");
    if (!f.category.trim()) return setErr("Choose or type a category");
    setBusy(true); setErr("");
    const body: TxInput = {
      kind: f.kind as "expense" | "income", amount, category: f.category.trim(), payment_method: f.payment_method,
      description: f.description.trim() || null, date: f.date, is_recurring: f.is_recurring,
      priority: f.priority === "auto" ? null : f.priority, apply_priority_to_category: f.priority !== "auto" && f.applyAll,
    };
    try {
      if (tx) await api.write("PATCH", `/transactions/${tx.id}`, { ...body, priority: body.priority ?? undefined });
      else await api.write("POST", "/transactions", { ...body, id: uuid() });
      const what = f.kind === "income" ? "Income" : "Spend";
      toast(tx ? `${what} updated` : `${what} added`);
      qc.invalidateQueries();
      onClose();
    } catch (e) {
      if (e instanceof QueuedOffline) { toast(e.message, "info"); onClose(); }
      else setErr(e instanceof ApiError ? (e.errors?.[0] ? `${e.errors[0].field}: ${e.errors[0].message}` : e.message) : "Could not save");
    } finally { setBusy(false); }
  }

  return (
    <Modal title={tx ? (f.kind === "income" ? "Edit income" : "Edit spend") : (f.kind === "income" ? "Add income" : "Add a spend")} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-ink/70 p-1">
          {(["expense", "income"] as const).map((k) => (
            <button key={k} onClick={() => set("kind", k)} className={`rounded-xl py-2 text-sm capitalize ${f.kind === k ? "bg-raised text-text" : "text-muted"}`}>{k}</button>
          ))}
        </div>
        <Field label="Amount (₹)"><Input inputMode="decimal" type="number" min="0" step="0.01" autoFocus value={f.amount} onChange={(e) => set("amount", e.target.value)} placeholder="0.00" /></Field>
        <Field label="Category" hint={suggested && f.priority === "auto" ? `Priority will be ${suggested}` : undefined}>
          <Input list="cat-list" value={f.category} onChange={(e) => set("category", e.target.value)} placeholder="Groceries, Rent, Movies…" />
          <datalist id="cat-list">{[...new Set([...(cats.data?.map((c) => c.category) ?? []), ...COMMON])].map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={f.kind === "income" ? "Received via" : "Paid with"}><Select value={f.payment_method} onChange={(e) => set("payment_method", e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
          <Field label="Date"><Input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
        </div>
        <Field label="Note (optional)"><Input maxLength={200} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="Merchant or reminder" /></Field>
        <Field label="Priority">
          <Select value={f.priority} onChange={(e) => set("priority", e.target.value as Priority | "auto")}>
            <option value="auto">Automatic</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select>
        </Field>
        {f.priority !== "auto" && (
          <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={f.applyAll} onChange={(e) => set("applyAll", e.target.checked)} /> Use this priority for every “{f.category || "…"}” spend</label>
        )}
        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={f.is_recurring} onChange={(e) => set("is_recurring", e.target.checked)} /> Repeats every month (critical ones are carried forward automatically)</label>
        {err && <p className="text-sm text-critical" role="alert">{err}</p>}
        <div className="flex gap-3 pt-1">
          <Btn className="flex-1" onClick={save} disabled={busy}>{busy ? "Saving…" : tx ? "Save changes" : f.kind === "income" ? "Add income" : "Add spend"}</Btn>
          <Btn variant="soft" onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </Modal>
  );
}
