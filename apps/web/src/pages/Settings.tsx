import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Btn, Card, Input, useToast } from "../components/ui";
import { api, ApiError, downloadExport, getApiUrl, logout, pinServer, setApiUrl, testServer, verifyServer } from "../lib/api";
import { describeDiscovery, discoverServer, portOf } from "../lib/discover";
import { Native } from "../lib/native";
import type { LearningEval } from "../lib/types";
import { testSms, allowApp, allowedApps, clearUpiLog, disableSms, enableSms, forgetUpiAccount, smsStatus, removeApp, isNative, openUpiSettings, pendingUpiCount, syncUpi, trustSender, untrustSender, upiAccess, upiDiagnostics, UpiLogEntry, SmsTestResult } from "../lib/upi";

interface EvalRes { run_id: string; provider: string; n: number; metrics: Record<string, number | null>; results: { qtype: string; question: string; answer: string; accuracy: boolean | null; hallucinated: boolean; relevant: boolean }[] }
const RESULT_LABEL: Record<string, string> = {
  captured: "Captured - waiting to upload",
  not_debit: "Ignored: looks like money received, a refund or a failed payment",
  no_debit_word: "Ignored: no 'paid / debited / sent' wording",
  no_amount: "Ignored: no ₹ amount found",
  bad_amount: "Ignored: amount could not be read",
  empty: "Ignored: empty notification",
  not_bank_sender: "Ignored: this sender is not on the built-in bank list and the message doesn't look like a bank alert (no masked account number). If it IS your bank, tap \"Always trust this sender\"",
  duplicate: "Skipped: the same payment was already captured from the other source (payment-app notification / bank SMS)",
  captured_review_new_sender: "Captured for review: first payment from this SMS sender. Confirm it in Transactions, and tap \"Always trust this sender\" if it is your bank",
  captured_review_unclear_wording: "Captured for review: the message wording could also mean money received",
  captured_review_possible_duplicate: "Captured for review: same amount and time as another capture, but a different payee name",
  unlisted_app: "Not read: the app named above (the one that showed this notification - NOT who you paid) is not on your allowed list. Allow it only if it is the UPI/bank app you pay FROM. Shop and delivery apps (Zepto, Swiggy, Amazon...) only show order updates, so leave those out",
};
const METRIC_LABEL: Record<string, string> = { accuracy: "Correct answers", hallucination_rate: "Invented numbers", groundedness: "Backed by your data", relevance: "On topic", refusal_accuracy: "Declined off-topic", median_latency_ms: "Median speed (ms)" };

export default function Settings() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ email: string; email_notifications: boolean; account_id: string; ai_enabled: boolean; learn_categories: boolean }>("/auth/me") });
  const learning = useQuery({ queryKey: ["learning"], queryFn: () => api.get<{ enabled: boolean; labels: number; receivers: number; categories: number; model_ready: boolean }>("/plan/learning") });
  const [lev, setLev] = useState<LearningEval | null>(null);
  const [levBusy, setLevBusy] = useState(false);
  const audit = useQuery({ queryKey: ["audit"], queryFn: () => api.get<{ ts: string; action: string; detail: string }[]>("/account/audit") });
  const qc = useQueryClient();
  const toast = useToast();
  const [upi, setUpi] = useState({ granted: false, pending: 0 });
  const [apps, setApps] = useState<string[]>([]);
  const [sms, setSms] = useState({ granted: false, enabled: false });
  const [sample, setSample] = useState("");
  const [sampleSender, setSampleSender] = useState("");
  const [sampleRes, setSampleRes] = useState<SmsTestResult | null>(null);
  const [trusted, setTrusted] = useState<string[]>([]);
  const [foundAt, setFoundAt] = useState<string | null>(null);
  const [pkgInput, setPkgInput] = useState("");
  const [diag, setDiag] = useState<{ log: UpiLogEntry[]; connectedAt: number; trustedSenders?: string[] }>({ log: [], connectedAt: 0 });
  const [ev, setEv] = useState<EvalRes | null>(null);
  const [evBusy, setEvBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [srv, setSrv] = useState<{ ok: boolean; message: string } | null>(null);
  const [srvBusy, setSrvBusy] = useState(false);
  const [phoneIps, setPhoneIps] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);

  const refreshUpi = () => Promise.all([upiAccess(), pendingUpiCount(), upiDiagnostics(), allowedApps(), smsStatus()]).then(([granted, pending, d, a, sm]) => { setUpi({ granted, pending }); setDiag(d); setTrusted(d.trustedSenders); setApps(a); setSms(sm); });
  useEffect(() => {
    if (!isNative) return;
    refreshUpi();
    Native.getLocalAddresses().then((r) => setPhoneIps(r.addresses.filter((a) => !/^(rmnet|ccmni|v4-rmnet|ppp|tun|dummy|clat)/i.test(a.name)).map((a) => `${a.address} (${a.name})`).join(", "))).catch(() => {});
    const t = setInterval(refreshUpi, 4000); // live view while this screen is open
    return () => clearInterval(t);
  }, []);

  async function runEval() {
    setEvBusy(true);
    try { setEv(await api.post<EvalRes>("/chat/eval")); } catch (e) { toast(e instanceof ApiError ? e.message : "Evaluation failed", "err"); } finally { setEvBusy(false); }
  }
  async function del() {
    try {
      await api.post("/account/delete", { password: pw });
      if (me.data?.account_id) await forgetUpiAccount(me.data.account_id); // nothing of this account stays queued on the phone
      logout();
    } catch (e) { toast(e instanceof ApiError ? e.message : "Failed", "err"); }
  }
  async function findPc() {
    setSrvBusy(true); setFoundAt(null); setSrv({ ok: true, message: "Scanning your Wi-Fi… (about 5 seconds)" });
    const port = portOf(getApiUrl());
    const d = await discoverServer(port);
    if (!d.url) { setSrv({ ok: false, message: describeDiscovery(d, port) }); setSrvBusy(false); return; }
    const id = await verifyServer(d.url);
    if (id === "match" || d.url === getApiUrl()) {
      setApiUrl(d.url); setSrv({ ok: true, message: describeDiscovery(d, port) }); qc.invalidateQueries();
    } else if (id === "unverifiable") {
      // older API without identity support, or this session has no pinned server yet: the user decides
      setApiUrl(d.url); await pinServer(d.url).catch(() => false); setSrv({ ok: true, message: `${describeDiscovery(d, port)} (could not verify its identity - make sure it is your PC)` }); qc.invalidateQueries();
    } else {
      setFoundAt(d.url);
      setSrv({ ok: false, message: `A FinTrack server answered at ${d.url}, but it is NOT the server you are signed in to (different server key). It may be another computer on this Wi-Fi. If it really is your PC (for example after you reset its key), use it and sign in again.` });
    }
    setSrvBusy(false);
  }
  const senderOf = (pkg: string) => (pkg.startsWith("sms:") ? pkg.slice(4) : null);

  return (
    <div className="space-y-5 max-w-3xl">
      <h1 className="font-display text-3xl font-semibold">Settings</h1>
      <Card className="space-y-3">
        <p className="text-sm text-muted">Signed in as <b className="text-text">{me.data?.email}</b></p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={me.data?.email_notifications ?? false} onChange={async (e) => { await api.patch("/auth/me", { email_notifications: e.target.checked }); qc.invalidateQueries({ queryKey: ["me"] }); }} /> Email me when a new month's recurring payments are ready</label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={me.data?.ai_enabled ?? false} onChange={async (e) => { await api.patch("/auth/me", { ai_enabled: e.target.checked }); qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["ai-status"] }); }} />
          <span>Use the AI assistant <span className="text-muted">(chat, budget explanations, smarter import mapping). Your questions and the figures needed to answer them - totals, categories, amounts, dates and notes of matching transactions, never account numbers, UPI IDs or your e-mail - are sent to the AI provider configured on the server (Google Gemini or Groq). On free plans the provider may use this data to improve its services. Off = basic answers computed on the server only.</span></span></label>
        <div className="flex flex-wrap gap-2"><Link to="/import"><Btn variant="soft">Import a file</Btn></Link><Btn variant="soft" onClick={() => logout()}>Log out</Btn>
          <Btn variant="soft" onClick={async () => { try { await api.post("/auth/logout-all"); } catch { /* signed out anyway */ } logout(); }}>Log out on all devices</Btn></div>
      </Card>

      {isNative && (
        <Card className="space-y-3">
          <h2 className="font-display text-lg">Server</h2>
          <p className="text-sm text-muted">Using <b className="text-text break-all">{getApiUrl()}</b>. If your PC gets a new IP address the app searches your Wi-Fi for it automatically and switches only after the new address proves it is the same FinTrack server (signed check) - another device pretending to be FinTrack never receives your sign-in. You can also search by hand.</p>
          <div className="flex flex-wrap gap-2">
            <Btn variant="soft" disabled={srvBusy} onClick={async () => { setSrvBusy(true); setSrv(await testServer()); setSrvBusy(false); }}>Test connection</Btn>
            <Btn variant="soft" disabled={srvBusy} onClick={findPc}>Find my PC</Btn>
          </div>
          {srv && <p className={`text-xs ${srv.ok ? "text-low" : "text-high"}`}>{srv.message}</p>}
          {foundAt && <Btn variant="danger" className="!py-1.5" onClick={() => { setApiUrl(foundAt); setFoundAt(null); logout(); }}>It's my PC - use it and sign in again</Btn>}
          {phoneIps && <p className="text-xs text-muted">This phone's network address(es): {phoneIps}. The PC must be on the same network (same first three numbers) and have a different address.</p>}
        </Card>
      )}

      {isNative && (
        <Card className="space-y-3">
          <h2 className="font-display text-lg">UPI auto-capture</h2>
          <p className="text-sm text-muted">Payments are read automatically in the background once notification access is on - even when FinTrack is closed. Only the amount, time and merchant name are kept; account numbers, UPI IDs, phone numbers and reference IDs are discarded on the phone. Captured payments are uploaded about once a minute while the app is open and every time you open it. "Upload now" just does it immediately.</p>
          <ul className="text-sm space-y-1">
            <li>Notification access: <b className={upi.granted ? "text-low" : "text-high"}>{upi.granted ? "on" : "off"}</b></li>
            <li>Capture service: <b className={diag.connectedAt ? "text-low" : "text-high"}>{diag.connectedAt ? `running (connected ${new Date(diag.connectedAt).toLocaleString("en-IN")})` : "not connected yet"}</b>{!diag.connectedAt && upi.granted && <span className="text-muted"> - switch notification access off and on again for FinTrack</span>}</li>
            <li>Waiting to upload: <b>{upi.pending}</b></li>
          </ul>
          <div className="flex flex-wrap gap-2">
            {!upi.granted && <Btn onClick={() => openUpiSettings()}>Turn on in Android settings</Btn>}
            <Btn variant="soft" onClick={async () => { try { const n = await syncUpi(); toast(n ? `${n} payment${n === 1 ? "" : "s"} uploaded` : "Nothing waiting to upload", n ? "ok" : "info"); qc.invalidateQueries(); } catch (e) { toast(e instanceof ApiError ? e.message : "Upload failed - check the server address on the login screen", "err"); } refreshUpi(); }}>Upload now</Btn>
          </div>
          <div className="space-y-2 rounded-2xl border border-line/60 p-3">
            <p className="text-sm font-medium">Bank SMS capture <span className={sms.enabled ? "text-low" : "text-muted"}>({sms.enabled ? "on" : "off"})</span></p>
            <p className="text-xs text-muted">For payment apps that show no notification. Uses Android's <b>receive-only</b> SMS permission: FinTrack can see new messages as they arrive but can never read your inbox. Messages from people, phone numbers and promotional senders are dropped untouched. Debit alerts from banks on the built-in list (IDFC FIRST, SBI, HDFC, ICICI, Axis, Kotak and 40+ others) are recorded automatically from any of your accounts. A business sender that is not on the list is used only if the message looks like a real bank alert (masked account number + debit), and its first payment waits for you to confirm - tap "Always trust this sender" once if it is your bank. Text is parsed in memory and never saved or logged; only the amount, receiver name and time are kept.</p>
            <div className="flex flex-wrap gap-2">
              {!sms.enabled
                ? <Btn onClick={async () => { try { const r = await enableSms(); setSms(r); toast(r.enabled ? "Bank SMS capture is on" : "Permission was not granted", r.enabled ? "ok" : "err"); } catch { toast("Could not enable SMS capture", "err"); } }}>Turn on (asks for SMS permission)</Btn>
                : <Btn variant="soft" onClick={async () => setSms(await disableSms())}>Turn off</Btn>}
            </div>
            <details>
              <summary className="text-xs text-muted cursor-pointer">Test a bank message (nothing is saved or sent)</summary>
              <div className="mt-2 space-y-2">
                <Input value={sampleSender} onChange={(e) => { setSampleSender(e.target.value); setSampleRes(null); }} placeholder="Sender shown in your SMS app, e.g. JD-IDFCFB-S (optional)" autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-label="SMS sender" />
                <textarea value={sample} onChange={(e) => { setSample(e.target.value); setSampleRes(null); }} rows={4} placeholder="Paste a bank SMS here to see what FinTrack would capture" className="w-full rounded-2xl bg-ink/70 border border-line/70 px-3 py-2 text-xs outline-none focus:border-brand" aria-label="Bank SMS to test" />
                <Btn variant="soft" className="!py-1.5" disabled={!sample.trim()} onClick={async () => setSampleRes(await testSms(sample, sampleSender))}>Check</Btn>
                {sampleRes && (
                  <div className="text-xs space-y-1.5">
                    {sampleRes.result === "ok"
                      ? <p className="text-low">Would be captured: amount ₹{sampleRes.amount}{sampleRes.receiver ? `, receiver ${sampleRes.receiver}` : ", receiver not found"}{sampleRes.rrnFound ? ", RRN found (used only for de-duplication, not stored)" : ", no RRN found"}. Account digits and balance are ignored.</p>
                      : <p className="text-high">Would be ignored: {RESULT_LABEL[sampleRes.result] ?? sampleRes.result}</p>}
                    {sampleRes.result === "ok" && sampleRes.sender && <p className={sampleRes.sender === "known" && !sampleRes.review ? "text-low" : "text-high"}>{
                      sampleRes.sender === "known" ? (sampleRes.review ? "Sender: known bank, but the wording is unclear, so it would wait for you to confirm." : "Sender: known bank (or trusted) - recorded automatically.")
                      : sampleRes.sender === "new" ? "Sender: not on the built-in list, but this looks like a bank alert - the first payment would wait for you to confirm, then you can trust the sender."
                      : sampleRes.sender === "not_bank" ? "Sender: not a known bank and the message has no masked account number - it would be ignored unless you trust this sender."
                      : "Sender: a phone number or promotional sender - always ignored."}</p>}
                    <p className="text-muted">Masked copy you can safely share (balance, long numbers and the receiver name hidden):</p>
                    <pre className="whitespace-pre-wrap rounded-xl bg-ink/60 p-2 text-[11px]">{sampleRes.masked}</pre>
                    <Btn variant="ghost" className="!py-1" onClick={() => navigator.clipboard?.writeText(sampleRes.masked).then(() => toast("Masked message copied"))}>Copy masked message</Btn>
                  </div>
                )}
              </div>
            </details>
            {trusted.length > 0 && (
              <div className="space-y-1"><p className="text-xs text-muted">SMS senders you trust (in addition to the built-in bank list):</p>
                <ul className="text-xs space-y-1">{trusted.map((t) => <li key={t} className="flex items-center justify-between rounded-xl bg-ink/50 px-2.5 py-1.5">{t}<button className="text-critical" onClick={async () => { await untrustSender(t); refreshUpi(); }} aria-label={`Stop trusting ${t}`}>Remove</button></li>)}</ul></div>
            )}
            {!sms.granted && !sms.enabled && <p className="text-xs text-muted">If Android does not show the permission prompt or the option is greyed out: Settings → Apps → FinTrack → ⋮ → Allow restricted settings, then try again.</p>}
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Payment apps FinTrack may read</p>
            <p className="text-xs text-muted">Built in: Google Pay, PhonePe, Paytm, BHIM, Amazon Pay, CRED and some bank apps. If you use another UPI or banking app, add it here (its Android package name, for example com.example.bank). Debug builds list unknown apps in the capture log below with an "Allow this app" button.</p>
            {apps.length > 0 && <ul className="text-xs space-y-1">{apps.map((a) => <li key={a} className="flex items-center justify-between rounded-xl bg-ink/50 px-2.5 py-1.5">{a}<button className="text-critical" onClick={async () => { await removeApp(a); refreshUpi(); }} aria-label={`Remove ${a}`}>Remove</button></li>)}</ul>}
            <div className="flex gap-2">
              <Input value={pkgInput} onChange={(e) => setPkgInput(e.target.value)} placeholder="com.example.bank" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="Package name" />
              <Btn variant="soft" disabled={!pkgInput.trim()} onClick={async () => { try { await allowApp(pkgInput.trim()); setPkgInput(""); toast("App added"); refreshUpi(); } catch (e) { toast(e instanceof Error ? e.message : "Invalid package name", "err"); } }}>Add</Btn>
            </div>
          </div>
          <details>
            <summary className="text-sm text-muted cursor-pointer">Capture log ({diag.log.length}) - why payments were captured or ignored</summary>
            <div className="mt-2 space-y-2">
              <p className="text-xs text-muted">Shows the app, the time and a result code only - never the notification text. In debug builds it also lists apps that are not on the allow-list but posted something that looks like a payment.</p>
              {diag.log.length === 0 ? <p className="text-xs text-muted">Nothing yet. Make a payment, then watch this list.</p> : (
                <ul className="text-xs space-y-1.5">
                  {[...diag.log].reverse().map((e, i) => (
                    <li key={i} className="rounded-xl bg-ink/50 p-2"><span className="text-muted">{new Date(e.ts).toLocaleTimeString("en-IN")} · {e.pkg}</span><br />{RESULT_LABEL[e.result] ?? e.result}
                      {senderOf(e.pkg) && ["not_bank_sender", "captured_review_new_sender"].includes(e.result) && !trusted.includes(senderOf(e.pkg)!) && <Btn variant="soft" className="!py-1 !px-2.5 !text-xs ml-2" onClick={async () => { try { await trustSender(senderOf(e.pkg)!); toast("Sender trusted - its payments now count automatically"); refreshUpi(); } catch { toast("Could not trust this sender", "err"); } }}>Always trust this sender</Btn>}
                      {e.result === "unlisted_app" && !apps.includes(e.pkg) && <Btn variant="soft" className="!py-1 !px-2.5 !text-xs ml-2" onClick={async () => { try { await allowApp(e.pkg); toast("App allowed - make a payment to test"); refreshUpi(); } catch { toast("Could not allow this app", "err"); } }}>Allow this app</Btn>}</li>
                  ))}
                </ul>
              )}
              <Btn variant="ghost" className="!py-1.5" onClick={async () => { await clearUpiLog(); refreshUpi(); }}>Clear log</Btn>
            </div>
          </details>
        </Card>
      )}

      <Card className="space-y-3">
        <h2 className="font-display text-lg">Learning your categories</h2>
        <p className="text-sm text-muted">When you pick or change a spend's category (or import a file with categories), FinTrack remembers it for that receiver and learns your style, so new payments - including captured UPI payments - get <b className="text-text">your</b> category instead of a generic guess. Your own choices always come first; the built-in merchant list is only the fallback. Spends it categorised this way show a <span className="text-brand">✦</span> mark. This runs only on your FinTrack server, from your own data: nothing is sent anywhere, and nothing is learned from payments you never touched.</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={me.data?.learn_categories ?? true} onChange={async (e) => { await api.patch("/auth/me", { learn_categories: e.target.checked }); qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["learning"] }); }} /> Learn from my category choices</label>
        {learning.data && <p className="text-xs text-muted">Learned from <b className="text-text">{learning.data.labels}</b> of your choices · {learning.data.receivers} receivers remembered · {learning.data.model_ready ? "guessing for new receivers is on" : `guessing for new receivers starts after ${10} choices in 2+ categories`}</p>}
        <Btn variant="soft" disabled={levBusy || !learning.data?.labels} onClick={async () => { setLevBusy(true); try { setLev(await api.post<LearningEval>("/plan/learning/evaluate")); } catch (e) { toast(e instanceof ApiError ? e.message : "Evaluation failed", "err"); } finally { setLevBusy(false); } }}>{levBusy ? "Measuring…" : "Measure how well it learns"}</Btn>
        {lev && (
          <div className="space-y-2 text-sm">
            <p className="text-xs text-muted">{lev.labels} of your categorised spends, oldest first: each one is predicted using only the choices you made before it.{lev.note ? ` ${lev.note}` : ""}</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-ink/50 p-3"><p className="text-xs text-muted">Built-in rules alone</p><p className="font-display text-xl num">{lev.builtin_rules_accuracy == null ? "–" : `${Math.round(lev.builtin_rules_accuracy * 100)}%`}</p></div>
              <div className="rounded-2xl bg-ink/50 p-3"><p className="text-xs text-muted">With your learning</p><p className="font-display text-xl num text-low">{lev.personalised_accuracy == null ? "–" : `${Math.round(lev.personalised_accuracy * 100)}%`}</p></div>
            </div>
            {lev.learning_curve.length > 1 && <p className="text-xs text-muted">Accuracy over time: {lev.learning_curve.map((c) => `${Math.round(c.accuracy_last_25 * 100)}%`).join(" → ")} (each step = 25 more choices)</p>}
          </div>
        )}
      </Card>

      <Card className="space-y-3">
        <h2 className="font-display text-lg">Check the assistant's accuracy</h2>
        <p className="text-sm text-muted">Asks the assistant a set of questions built from your own data, where the right answer is computed directly from your transactions, then scores correctness, invented numbers and relevance.</p>
        <Btn onClick={runEval} disabled={evBusy}>{evBusy ? "Running…" : "Run quality check"}</Btn>
        {ev && (
          <div className="space-y-3">
            <p className="text-xs text-muted">{ev.n} questions · answered by {ev.provider}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.entries(ev.metrics).map(([k, v]) => <div key={k} className="rounded-2xl bg-ink/50 p-3"><p className="text-xs text-muted">{METRIC_LABEL[k] ?? k}</p><p className="font-display text-xl num">{v == null ? "–" : k.includes("latency") ? v : `${Math.round(v * 100)}%`}</p></div>)}
            </div>
            <ul className="divide-y divide-line/40 text-sm">
              {ev.results.map((r) => <li key={r.question} className="py-2"><p>{r.question}</p><p className="text-xs text-muted">{r.answer.slice(0, 160)}</p><p className="text-xs mt-1">{r.accuracy === null ? "n/a" : r.accuracy ? "✓ correct" : "✗ incorrect"} · {r.hallucinated ? "✗ unsupported number" : "✓ grounded"}</p></li>)}
            </ul>
          </div>
        )}
      </Card>

      <Card className="space-y-3">
        <h2 className="font-display text-lg">Your data</h2>
        <Btn variant="soft" onClick={downloadExport}>Download everything as JSON</Btn>
        <details><summary className="text-sm text-muted cursor-pointer">Security activity</summary>
          <ul className="mt-2 text-xs text-muted space-y-1">{audit.data?.slice(0, 15).map((a, i) => <li key={i}>{new Date(a.ts + "Z").toLocaleString("en-IN")} · {a.action}{a.detail ? ` · ${a.detail}` : ""}</li>)}</ul></details>
        {!confirmDel ? <Btn variant="danger" onClick={() => setConfirmDel(true)}>Delete my account and data</Btn> : (
          <div className="space-y-2"><p className="text-sm text-critical">This permanently deletes all your data. Enter your password to confirm.</p>
            <div className="flex gap-2"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Password" /><Btn variant="danger" onClick={del} disabled={!pw}>Delete</Btn></div></div>
        )}
      </Card>
    </div>
  );
}
