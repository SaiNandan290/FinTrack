import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Btn, Card, Input, useToast } from "../components/ui";
import { api, ApiError, downloadExport, getApiUrl, logout, setApiUrl, testServer } from "../lib/api";
import { describeDiscovery, discoverServer, portOf } from "../lib/discover";
import { Native } from "../lib/native";
import { testSms, allowApp, allowedApps, clearUpiLog, disableSms, enableSms, smsStatus, removeApp, isNative, openUpiSettings, pendingUpiCount, syncUpi, upiAccess, upiDiagnostics, UpiLogEntry } from "../lib/upi";

interface EvalRes { run_id: string; provider: string; n: number; metrics: Record<string, number | null>; results: { qtype: string; question: string; answer: string; accuracy: boolean | null; hallucinated: boolean; relevant: boolean }[] }
const RESULT_LABEL: Record<string, string> = {
  captured: "Captured - waiting to upload",
  not_debit: "Ignored: looks like money received, a refund or a failed payment",
  no_debit_word: "Ignored: no 'paid / debited / sent' wording",
  no_amount: "Ignored: no ₹ amount found",
  bad_amount: "Ignored: amount could not be read",
  empty: "Ignored: empty notification",
  unlisted_app: "Not read: the app named above (the one that showed this notification - NOT who you paid) is not on your allowed list. Allow it only if it is the UPI/bank app you pay FROM. Shop and delivery apps (Zepto, Swiggy, Amazon...) only show order updates, so leave those out",
};
const METRIC_LABEL: Record<string, string> = { accuracy: "Correct answers", hallucination_rate: "Invented numbers", groundedness: "Backed by your data", relevance: "On topic", refusal_accuracy: "Declined off-topic", median_latency_ms: "Median speed (ms)" };

export default function Settings() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ email: string; email_notifications: boolean }>("/auth/me") });
  const audit = useQuery({ queryKey: ["audit"], queryFn: () => api.get<{ ts: string; action: string; detail: string }[]>("/account/audit") });
  const qc = useQueryClient();
  const toast = useToast();
  const [upi, setUpi] = useState({ granted: false, pending: 0 });
  const [apps, setApps] = useState<string[]>([]);
  const [sms, setSms] = useState({ granted: false, enabled: false });
  const [sample, setSample] = useState("");
  const [sampleRes, setSampleRes] = useState<{ result: string; masked: string; amount?: number; receiver?: string; rrnFound?: boolean } | null>(null);
  const [pkgInput, setPkgInput] = useState("");
  const [diag, setDiag] = useState<{ log: UpiLogEntry[]; connectedAt: number }>({ log: [], connectedAt: 0 });
  const [ev, setEv] = useState<EvalRes | null>(null);
  const [evBusy, setEvBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [srv, setSrv] = useState<{ ok: boolean; message: string } | null>(null);
  const [srvBusy, setSrvBusy] = useState(false);
  const [phoneIps, setPhoneIps] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);

  const refreshUpi = () => Promise.all([upiAccess(), pendingUpiCount(), upiDiagnostics(), allowedApps(), smsStatus()]).then(([granted, pending, d, a, sm]) => { setUpi({ granted, pending }); setDiag(d); setApps(a); setSms(sm); });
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
    try { await api.post("/account/delete", { password: pw }); logout(); } catch (e) { toast(e instanceof ApiError ? e.message : "Failed", "err"); }
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <h1 className="font-display text-3xl font-semibold">Settings</h1>
      <Card className="space-y-3">
        <p className="text-sm text-muted">Signed in as <b className="text-text">{me.data?.email}</b></p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={me.data?.email_notifications ?? false} onChange={async (e) => { await api.patch("/auth/me", { email_notifications: e.target.checked }); qc.invalidateQueries({ queryKey: ["me"] }); }} /> Email me when a new month's recurring payments are ready</label>
        <div className="flex flex-wrap gap-2"><Link to="/import"><Btn variant="soft">Import a file</Btn></Link><Btn variant="soft" onClick={() => logout()}>Log out</Btn></div>
      </Card>

      {isNative && (
        <Card className="space-y-3">
          <h2 className="font-display text-lg">Server</h2>
          <p className="text-sm text-muted">Using <b className="text-text break-all">{getApiUrl()}</b>. If your PC gets a new IP address the app searches your Wi-Fi for it automatically; you can also do it by hand.</p>
          <div className="flex flex-wrap gap-2">
            <Btn variant="soft" disabled={srvBusy} onClick={async () => { setSrvBusy(true); setSrv(await testServer()); setSrvBusy(false); }}>Test connection</Btn>
            <Btn variant="soft" disabled={srvBusy} onClick={async () => { setSrvBusy(true); setSrv({ ok: true, message: "Scanning your Wi-Fi… (about 5 seconds)" }); const port = portOf(getApiUrl()); const d = await discoverServer(port); if (d.url) setApiUrl(d.url); setSrv({ ok: !!d.url, message: describeDiscovery(d, port) }); setSrvBusy(false); if (d.url) qc.invalidateQueries(); }}>Find my PC</Btn>
          </div>
          {srv && <p className={`text-xs ${srv.ok ? "text-low" : "text-high"}`}>{srv.message}</p>}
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
            <p className="text-xs text-muted">For payment apps that show no notification. Uses Android's <b>receive-only</b> SMS permission: FinTrack can see new messages as they arrive but can never read your inbox. A message is looked at only if its sender is a bank-style ID such as VM-HDFCBK; messages from contacts, phone numbers and everything else are dropped untouched. Text is parsed in memory and never saved or logged; only the amount, receiver name and time are kept. Account digits, balance and the RRN are not stored.</p>
            <div className="flex flex-wrap gap-2">
              {!sms.enabled
                ? <Btn onClick={async () => { try { const r = await enableSms(); setSms(r); toast(r.enabled ? "Bank SMS capture is on" : "Permission was not granted", r.enabled ? "ok" : "err"); } catch { toast("Could not enable SMS capture", "err"); } }}>Turn on (asks for SMS permission)</Btn>
                : <Btn variant="soft" onClick={async () => setSms(await disableSms())}>Turn off</Btn>}
            </div>
            <details>
              <summary className="text-xs text-muted cursor-pointer">Test a bank message (nothing is saved or sent)</summary>
              <div className="mt-2 space-y-2">
                <textarea value={sample} onChange={(e) => { setSample(e.target.value); setSampleRes(null); }} rows={4} placeholder="Paste a bank SMS here to see what FinTrack would capture" className="w-full rounded-2xl bg-ink/70 border border-line/70 px-3 py-2 text-xs outline-none focus:border-brand" aria-label="Bank SMS to test" />
                <Btn variant="soft" className="!py-1.5" disabled={!sample.trim()} onClick={async () => setSampleRes(await testSms(sample))}>Check</Btn>
                {sampleRes && (
                  <div className="text-xs space-y-1.5">
                    {sampleRes.result === "ok"
                      ? <p className="text-low">Would be captured: amount ₹{sampleRes.amount}{sampleRes.receiver ? `, receiver ${sampleRes.receiver}` : ", receiver not found"}{sampleRes.rrnFound ? ", RRN found (used only for de-duplication, not stored)" : ", no RRN found"}. Account digits and balance are ignored.</p>
                      : <p className="text-high">Would be ignored: {RESULT_LABEL[sampleRes.result] ?? sampleRes.result}</p>}
                    <p className="text-muted">Masked copy you can safely share (balance, long numbers and the receiver name hidden):</p>
                    <pre className="whitespace-pre-wrap rounded-xl bg-ink/60 p-2 text-[11px]">{sampleRes.masked}</pre>
                    <Btn variant="ghost" className="!py-1" onClick={() => navigator.clipboard?.writeText(sampleRes.masked).then(() => toast("Masked message copied"))}>Copy masked message</Btn>
                  </div>
                )}
              </div>
            </details>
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
