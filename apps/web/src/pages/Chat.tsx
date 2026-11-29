import { ChevronDown, SendHorizonal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn, Card, Skeleton } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { ChatReply, ChatSource } from "../lib/types";

interface Msg { role: "user" | "assistant"; content: string; sources?: ChatSource[]; provider?: string; notice?: string | null }
const TOOL_LABEL: Record<string, string> = {
  get_month_summary: "Month summary", spend_by_category: "Spend by category", search_transactions: "Transaction search",
  compare_months: "Month comparison", get_goals_progress: "Goals", get_budget_plan: "Budget plan", get_budget_limits: "Budget limits",
};
const IDEAS = ["How much did I spend this month?", "Which category costs me the most?", "Where can I cut to hit my goal?", "Compare this month with last month", "What's the difference between SIP and FD?"];

export default function Chat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: () => api.get<{ configured: boolean; provider: string; model: string | null; user_enabled: boolean }>("/chat/status") });
  const qc = useQueryClient();
  const enableAi = async () => { await api.patch("/auth/me", { ai_enabled: true }); qc.invalidateQueries({ queryKey: ["ai-status"] }); qc.invalidateQueries({ queryKey: ["me"] }); };
  const [ping, setPing] = useState<string>("");

  useEffect(() => {
    api.get<{ question: string; answer: string; sources: ChatSource[]; provider: string }[]>("/chat/history?limit=10").then((h) =>
      setMsgs(h.flatMap((x) => [{ role: "user" as const, content: x.question }, { role: "assistant" as const, content: x.answer, sources: x.sources ?? [], provider: x.provider }]))).catch(() => {});
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);

  async function send(q: string) {
    if (!q.trim() || busy) return;
    const history = msgs.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    setMsgs((m) => [...m, { role: "user", content: q }]); setText(""); setBusy(true);
    try {
      const r = await api.post<ChatReply>("/chat", { message: q, history });
      setMsgs((m) => [...m, { role: "assistant", content: r.answer, sources: r.sources, provider: r.provider, notice: r.notice }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: e instanceof ApiError ? e.message : "I couldn't reach the server. Try again in a moment." }]);
    } finally { setBusy(false); }
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-9rem)] md:h-[calc(100dvh-4rem)] max-w-3xl mx-auto">
      <h1 className="font-display text-3xl font-semibold mb-3">Ask about your money</h1>
      {ai.data?.configured && !ai.data.user_enabled && (
        <div className="mb-3 space-y-2 rounded-2xl bg-high/15 px-4 py-3 text-sm">
          <p><b>AI answers are off.</b> Until you turn them on you get basic answers worked out on the server. With AI on, your question and the figures needed to answer it (totals, categories, amounts, dates and notes of matching transactions - never account numbers, UPI IDs or your e-mail) are sent to {ai.data.provider === "groq" ? "Groq" : "Google Gemini"}. On free plans the provider may use this data to improve its services. You can turn it off any time in Settings.</p>
          <Btn className="!py-1.5" onClick={enableAi}>Enable AI</Btn>
        </div>
      )}
      {ai.data && (ai.data.user_enabled || !ai.data.configured) && (
        <div className={`mb-3 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2.5 text-sm ${ai.data.configured ? "bg-low/10 text-low" : "bg-high/15 text-high"}`}>
          <span className="flex-1 min-w-48">
            {ai.data.configured ? `AI connected: ${ai.data.provider} (${ai.data.model})` : "AI is not connected. Add GEMINI_API_KEY to apps/api/.env and restart the API. Basic answers still work."}
          </span>
          <Btn variant="soft" className="!py-1.5" onClick={async () => { setPing("Testing…"); const r = await api.post<{ ok: boolean; reply?: string; error?: string }>("/chat/ping"); setPing(r.ok ? "Connection works" : r.error ?? "Failed"); }}>Test connection</Btn>
          {ping && <span className="w-full text-xs text-text">{ping}</span>}
        </div>
      )}
      <div className="flex-1 overflow-y-auto space-y-4 pr-1">
        {msgs.length === 0 && (
          <Card className="space-y-3">
            <p className="text-sm text-muted">I answer from your own transactions, budgets and goals, and I can explain general money topics. Every figure comes with the data it was based on.</p>
            <div className="flex flex-wrap gap-2">{IDEAS.map((i) => <button key={i} onClick={() => send(i)} className="rounded-full bg-raised hover:bg-line px-3.5 py-1.5 text-sm">{i}</button>)}</div>
          </Card>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={`max-w-[88%] rounded-3xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${m.role === "user" ? "bg-brand text-ink" : "bg-surface border border-line/60"}`}>
              {m.content}
              {m.notice && <p className="mt-2 text-xs text-high">{m.notice}</p>}
              {m.role === "assistant" && m.sources && m.sources.length > 0 && <Sources s={m.sources} />}
              {m.role === "assistant" && m.provider === "offline" && <p className="mt-2 text-xs text-muted">Basic mode: add an AI key on the server for open-ended answers.</p>}
            </div>
          </div>
        ))}
        {busy && <Skeleton className="h-12 w-48" />}
        <div ref={end} />
      </div>
      <form className="flex gap-2 pt-3" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Ask about spending, budgets, goals, saving…" aria-label="Message"
          className="flex-1 rounded-2xl bg-surface border border-line px-4 py-3 text-sm outline-none focus:border-brand" />
        <button className="rounded-2xl bg-brand text-ink px-4 disabled:opacity-50" disabled={busy || !text.trim()} aria-label="Send"><SendHorizonal size={18} /></button>
      </form>
    </div>
  );
}

function Sources({ s }: { s: ChatSource[] }) {
  const [open, setOpen] = useState(false);
  const total = s.reduce((a, x) => a + x.transaction_ids.length, 0);
  return (
    <div className="mt-3 border-t border-line/60 pt-2">
      <button className="flex items-center gap-1 text-xs text-muted hover:text-text" onClick={() => setOpen(!open)} aria-expanded={open}>
        Based on {total} transaction{total === 1 ? "" : "s"} <ChevronDown size={14} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {s.map((x, i) => <li key={i}><b className="text-text">{TOOL_LABEL[x.tool] ?? x.tool}</b>{Object.keys(x.args).length ? ` (${Object.entries(x.args).map(([k, v]) => `${k}: ${v}`).join(", ")})` : ""} · {x.transaction_ids.length} record{x.transaction_ids.length === 1 ? "" : "s"}{x.transaction_ids.length ? ` · ids ${x.transaction_ids.slice(0, 3).map((id) => id.slice(0, 8)).join(", ")}${x.transaction_ids.length > 3 ? "…" : ""}` : ""}</li>)}
        </ul>
      )}
    </div>
  );
}
