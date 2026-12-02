import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Btn, Card, Input, useToast } from "../components/ui";
import { api, ApiError, testServer } from "../lib/api";
import { METRIC_LABEL, RESULT_LABEL } from "../lib/labels";
import type { LearningEval } from "../lib/types";
import { clearUpiLog, isNative, testSms, upiDiagnostics, type SmsTestResult, type UpiLogEntry } from "../lib/upi";

interface Me { is_admin: boolean }
interface Stats { users: number; admins: number; transactions: number; captured_upi: number; requests_24h: number; errors_24h: number; failed_logins_24h: number; ai_calls_today: number; ai_daily_cap: number; log_retention_days: number }
interface LogRow { id: number; ts: string; level: string; request_id: string | null; user_id: number | null; method: string | null; path: string | null; status: number | null; latency_ms: number | null; message: string | null }
interface AuditRow { id: number; ts: string; user_id: number | null; action: string; detail: string | null }
interface AiStatus { provider: string; configured: boolean; model: string | null; gemini_key_set: boolean; groq_key_set: boolean; llm_provider_setting: string; calls_today: number; daily_cap: number }
interface EvalRes { run_id: string; provider: string; n: number; metrics: Record<string, number | null>; results: { qtype: string; question: string; answer: string; accuracy: boolean | null; hallucinated: boolean; relevant: boolean }[] }

const when = (ts: string) => new Date(ts + (ts.endsWith("Z") ? "" : "Z")).toLocaleString("en-IN");
const pct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)}%`);

export default function Admin() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me") });
  if (me.isLoading) return null;
  if (!me.data?.is_admin) return <Card><p className="text-sm">Administrators only.</p></Card>;
  return (
    <div className="space-y-5 max-w-5xl">
      <h1 className="font-display text-3xl font-semibold">Admin</h1>
      <p className="text-sm text-muted">System logs and testing tools. You can see technical activity (user numbers, pages, status codes, timings, sign-in events) but never another user's spends, notes, chats or e-mail. Quality checks run on your own account's data.</p>
      <StatsCard />
      <AiCard />
      <LearningCard />
      <LogsCard />
      <AuditCard />
      {isNative && <DeviceCard />}
    </div>
  );
}

function StatsCard() {
  const s = useQuery({ queryKey: ["admin-stats"], queryFn: () => api.get<Stats>("/admin/stats") });
  if (!s.data) return null;
  const tiles: [string, string | number][] = [["Users", s.data.users], ["Admins", s.data.admins], ["Spends", s.data.transactions], ["Captured UPI", s.data.captured_upi],
    ["Requests (24 h)", s.data.requests_24h], ["Server errors (24 h)", s.data.errors_24h], ["Failed sign-ins (24 h)", s.data.failed_logins_24h], ["AI calls today", `${s.data.ai_calls_today} / ${s.data.ai_daily_cap}`]];
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg">Overview</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{tiles.map(([k, v]) => <div key={k} className="rounded-2xl bg-ink/50 p-3"><p className="text-xs text-muted">{k}</p><p className="font-display text-xl num">{v}</p></div>)}</div>
      <p className="text-xs text-muted">Request logs are kept for {s.data.log_retention_days} days.</p>
    </Card>
  );
}

function AiCard() {
  const toast = useToast();
  const st = useQuery({ queryKey: ["admin-ai"], queryFn: () => api.get<AiStatus>("/admin/ai/status") });
  const [ping, setPing] = useState("");
  const [srv, setSrv] = useState("");
  const [ev, setEv] = useState<EvalRes | null>(null);
  const [busy, setBusy] = useState(false);
  async function runEval() {
    setBusy(true);
    try { setEv(await api.post<EvalRes>("/admin/ai/eval")); } catch (e) { toast(e instanceof ApiError ? e.message : "Evaluation failed", "err"); } finally { setBusy(false); }
  }
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg">AI assistant</h2>
      {st.data && <p className="text-sm">{st.data.configured ? <>Connected: <b>{st.data.provider}</b> ({st.data.model})</> : <>Not connected - add GEMINI_API_KEY (or GROQ_API_KEY) to the API settings and restart it.</>}
        <span className="text-muted"> · setting {st.data.llm_provider_setting} · Gemini key {st.data.gemini_key_set ? "set" : "not set"} · Groq key {st.data.groq_key_set ? "set" : "not set"} · {st.data.calls_today}/{st.data.daily_cap} calls today</span></p>}
      <div className="flex flex-wrap gap-2">
        <Btn variant="soft" onClick={async () => { setPing("Testing…"); try { const r = await api.post<{ ok: boolean; reply?: string; error?: string }>("/admin/ai/ping"); setPing(r.ok ? "AI connection works" : r.error ?? "Failed"); } catch (e) { setPing(e instanceof ApiError ? e.message : "Failed"); } }}>Test AI connection</Btn>
        <Btn variant="soft" onClick={async () => { setSrv("Testing…"); setSrv((await testServer()).message); }}>Test server connection</Btn>
      </div>
      {ping && <p className="text-xs">{ping}</p>}
      {srv && <p className="text-xs">{srv}</p>}
      <div className="space-y-2 border-t border-line/50 pt-3">
        <p className="text-sm font-medium">Quality check</p>
        <p className="text-xs text-muted">Asks the assistant questions built from <b>your own</b> data, where the right answer is computed directly from your transactions, then scores correctness, invented numbers and relevance. Uses AI calls if AI is on for your account.</p>
        <Btn onClick={runEval} disabled={busy}>{busy ? "Running…" : "Run quality check"}</Btn>
        {ev && (
          <div className="space-y-3">
            <p className="text-xs text-muted">{ev.n} questions · answered by {ev.provider}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.entries(ev.metrics).map(([k, v]) => <div key={k} className="rounded-2xl bg-ink/50 p-3"><p className="text-xs text-muted">{METRIC_LABEL[k] ?? k}</p><p className="font-display text-xl num">{v == null ? "–" : k.includes("latency") ? v : pct(v)}</p></div>)}
            </div>
            <ul className="divide-y divide-line/40 text-sm">
              {ev.results.map((r) => <li key={r.question} className="py-2"><p>{r.question}</p><p className="text-xs text-muted">{r.answer.slice(0, 160)}</p><p className="text-xs mt-1">{r.accuracy === null ? "n/a" : r.accuracy ? "✓ correct" : "✗ incorrect"} · {r.hallucinated ? "✗ unsupported number" : "✓ grounded"}</p></li>)}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

function LearningCard() {
  const toast = useToast();
  const [lev, setLev] = useState<LearningEval | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg">Category learning - evaluation</h2>
      <p className="text-xs text-muted">Compares the built-in rules with the personalised categoriser on <b>your own</b> categorised spends, oldest first: each spend is predicted using only the choices made before it. Counts only - no receiver names.</p>
      <Btn variant="soft" disabled={busy} onClick={async () => { setBusy(true); try { setLev(await api.post<LearningEval>("/admin/learning/evaluate")); } catch (e) { toast(e instanceof ApiError ? e.message : "Evaluation failed", "err"); } finally { setBusy(false); } }}>{busy ? "Measuring…" : "Measure how well it learns"}</Btn>
      {lev && (
        <div className="space-y-2 text-sm">
          <p className="text-xs text-muted">{lev.labels} categorised spends.{lev.note ? ` ${lev.note}` : ""}</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-ink/50 p-3"><p className="text-xs text-muted">Built-in rules alone</p><p className="font-display text-xl num">{pct(lev.builtin_rules_accuracy)}</p></div>
            <div className="rounded-2xl bg-ink/50 p-3"><p className="text-xs text-muted">With learning</p><p className="font-display text-xl num text-low">{pct(lev.personalised_accuracy)}</p></div>
          </div>
          {lev.learning_curve.length > 1 && <p className="text-xs text-muted">Accuracy over time: {lev.learning_curve.map((c) => pct(c.accuracy_last_25)).join(" → ")} (each step = 25 more choices)</p>}
        </div>
      )}
    </Card>
  );
}

function LogsCard() {
  const [level, setLevel] = useState("");
  const [path, setPath] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [rows, setRows] = useState<LogRow[]>([]);
  const [busy, setBusy] = useState(false);
  const load = async (before?: number) => {
    setBusy(true);
    const p = new URLSearchParams({ limit: "100", ...(level && { level }), ...(path.trim() && { path: path.trim() }), ...(errorsOnly && { min_status: "500" }), ...(before && { before_id: String(before) }) });
    try { const r = await api.get<LogRow[]>(`/admin/logs?${p}`); setRows((cur) => (before ? [...cur, ...r] : r)); } finally { setBusy(false); }
  };
  useEffect(() => { load(); }, [level, errorsOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg">Request log</h2>
      <div className="flex flex-wrap gap-2 items-center text-sm">
        <select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-2xl bg-ink/70 border border-line/70 px-3 py-2" aria-label="Level"><option value="">All levels</option><option>INFO</option><option>WARN</option><option>ERROR</option></select>
        <Input value={path} onChange={(e) => setPath(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") load(); }} placeholder="Path starts with, e.g. /upi" className="max-w-60" aria-label="Path filter" />
        <label className="flex items-center gap-2"><input type="checkbox" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} /> Server errors only</label>
        <Btn variant="soft" className="!py-1.5" onClick={() => load()}>Refresh</Btn>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-muted text-left"><tr><th className="py-1 pr-3">Time</th><th className="pr-3">Level</th><th className="pr-3">User #</th><th className="pr-3">Request</th><th className="pr-3">Status</th><th className="pr-3">ms</th><th>Detail</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-t border-line/40"><td className="py-1 pr-3 whitespace-nowrap">{when(r.ts)}</td><td className={`pr-3 ${r.level === "ERROR" ? "text-critical" : r.level === "WARN" ? "text-high" : ""}`}>{r.level}</td><td className="pr-3">{r.user_id ?? "–"}</td><td className="pr-3 break-all">{r.method} {r.path}</td><td className="pr-3">{r.status}</td><td className="pr-3 num">{r.latency_ms}</td><td className="break-all">{r.message}{r.request_id && r.level === "ERROR" ? ` (request ${r.request_id})` : ""}</td></tr>
          ))}</tbody>
        </table>
      </div>
      {rows.length === 0 && !busy && <p className="text-xs text-muted">No matching requests.</p>}
      {rows.length >= 100 && <Btn variant="ghost" className="!py-1.5" disabled={busy} onClick={() => load(rows[rows.length - 1].id)}>Load older</Btn>}
    </Card>
  );
}

function AuditCard() {
  const [action, setAction] = useState("");
  const [rows, setRows] = useState<AuditRow[]>([]);
  const load = async (before?: number) => {
    const p = new URLSearchParams({ limit: "100", ...(action && { action }), ...(before && { before_id: String(before) }) });
    const r = await api.get<AuditRow[]>(`/admin/audit?${p}`);
    setRows((cur) => (before ? [...cur, ...r] : r));
  };
  useEffect(() => { load(); }, [action]); // eslint-disable-line react-hooks/exhaustive-deps
  const ACTIONS = ["login", "login_failed", "register", "logout_all", "upi_ingest", "import_transactions", "import_budget", "rollover", "ai_consent", "account_deleted", "admin_granted", "admin_claim_failed"];
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg">Security activity (all accounts)</h2>
      <select value={action} onChange={(e) => setAction(e.target.value)} className="rounded-2xl bg-ink/70 border border-line/70 px-3 py-2 text-sm" aria-label="Action"><option value="">All events</option>{ACTIONS.map((a) => <option key={a}>{a}</option>)}</select>
      <ul className="text-xs space-y-1">{rows.map((a) => <li key={a.id} className={a.action.includes("failed") ? "text-high" : "text-muted"}>{when(a.ts)} · user {a.user_id ?? "–"} · {a.action}{a.detail ? ` · ${a.detail}` : ""}</li>)}</ul>
      {rows.length >= 100 && <Btn variant="ghost" className="!py-1.5" onClick={() => load(rows[rows.length - 1].id)}>Load older</Btn>}
    </Card>
  );
}

/** Phone-only tools: they read this phone's own capture log and run the SMS parser locally. */
function DeviceCard() {
  const toast = useToast();
  const [log, setLog] = useState<UpiLogEntry[]>([]);
  const [sample, setSample] = useState("");
  const [sender, setSender] = useState("");
  const [res, setRes] = useState<SmsTestResult | null>(null);
  const refresh = () => upiDiagnostics().then((d) => setLog(d.log));
  useEffect(() => { refresh(); const t = setInterval(refresh, 4000); return () => clearInterval(t); }, []);
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg">This phone: capture log &amp; SMS tester</h2>
      <p className="text-xs text-muted">The log shows the app or SMS sender, the time and a result code only - never message text. The tester runs on this phone; nothing is saved or sent.</p>
      {log.length === 0 ? <p className="text-xs text-muted">Nothing captured or ignored yet.</p> : (
        <ul className="text-xs space-y-1.5">{[...log].reverse().map((e, i) => <li key={i} className="rounded-xl bg-ink/50 p-2"><span className="text-muted">{new Date(e.ts).toLocaleTimeString("en-IN")} · {e.pkg}</span><br />{RESULT_LABEL[e.result] ?? e.result}</li>)}</ul>
      )}
      <Btn variant="ghost" className="!py-1.5" onClick={async () => { await clearUpiLog(); refresh(); }}>Clear log</Btn>
      <div className="space-y-2 border-t border-line/50 pt-3">
        <p className="text-sm font-medium">Test a bank message</p>
        <Input value={sender} onChange={(e) => { setSender(e.target.value); setRes(null); }} placeholder="Sender, e.g. JD-IDFCFB-S (optional)" autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-label="SMS sender" />
        <textarea value={sample} onChange={(e) => { setSample(e.target.value); setRes(null); }} rows={4} placeholder="Paste a bank SMS" className="w-full rounded-2xl bg-ink/70 border border-line/70 px-3 py-2 text-xs outline-none focus:border-brand" aria-label="Bank SMS to test" />
        <Btn variant="soft" className="!py-1.5" disabled={!sample.trim()} onClick={async () => setRes(await testSms(sample, sender))}>Check</Btn>
        {res && (
          <div className="text-xs space-y-1.5">
            {res.result === "ok" || res.result === "ok_in"
              ? <p className="text-low">Would be captured as {res.direction === "credit" ? <b>money in (income{res.hint ? `, ${res.hint}` : ""})</b> : <b>money out (spend)</b>}: amount ₹{res.amount}{res.receiver ? `, ${res.direction === "credit" ? "payer" : "receiver"} ${res.receiver}` : `, ${res.direction === "credit" ? "payer" : "receiver"} not found`}{res.mode ? `, method ${res.mode.replace("_", " ").toLowerCase()}` : ""}{res.rrnFound ? ", RRN found (used only for de-duplication, not stored)" : ", no RRN found"}.</p>
              : <p className="text-high">Would be ignored: {RESULT_LABEL[res.result] ?? res.result}</p>}
            {(res.result === "ok" || res.result === "ok_in") && res.sender && <p className={res.sender === "known" && !res.review ? "text-low" : "text-high"}>{
              res.sender === "known" ? (res.review ? "Sender: known bank, but the wording is unclear - it would wait for confirmation." : "Sender: known bank (or trusted) - recorded automatically.")
              : res.sender === "new" ? "Sender: not on the built-in list, but looks like a bank alert - first payment waits for confirmation."
              : res.sender === "not_bank" ? "Sender: not a known bank and no masked account number - ignored unless trusted."
              : "Sender: a phone number or promotional sender - always ignored."}</p>}
            <p className="text-muted">Masked copy (every number except the amount, UPI IDs and names hidden):</p>
            <pre className="whitespace-pre-wrap rounded-xl bg-ink/60 p-2 text-[11px]">{res.masked}</pre>
            <Btn variant="ghost" className="!py-1" onClick={() => navigator.clipboard?.writeText(res.masked).then(() => toast("Masked message copied"))}>Copy masked message</Btn>
          </div>
        )}
      </div>
    </Card>
  );
}
