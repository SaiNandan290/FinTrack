import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Btn, Card, Input, useToast } from "../components/ui";
import { api, ApiError, downloadExport, getApiUrl, logout, pinServer, setApiUrl, verifyServer } from "../lib/api";
import { describeDiscovery, discoverServer, portOf } from "../lib/discover";
import { Native } from "../lib/native";
import { RESULT_LABEL } from "../lib/labels";
import { allowApp, allowedApps, creditsEnabled, setCreditsEnabled, disableSms, enableSms, forgetUpiAccount, smsStatus, removeApp, isNative, openUpiSettings, pendingUpiCount, phonePin, syncUpi, trustSender, untrustSender, upiAccess, upiDiagnostics, UpiLogEntry, type PhonePin } from "../lib/upi";
import ThisPhone, { type Naming } from "../components/ThisPhone";

export default function Settings() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ email: string; email_notifications: boolean; account_id: string; ai_enabled: boolean; learn_categories: boolean; is_admin: boolean }>("/auth/me") });
  const boot = useQuery({ queryKey: ["admin-bootstrap"], queryFn: () => api.get<{ available: boolean }>("/admin/bootstrap") });
  const [claim, setClaim] = useState({ token: "", password: "" });
  const learning = useQuery({ queryKey: ["learning"], queryFn: () => api.get<{ enabled: boolean; labels: number; receivers: number; categories: number; model_ready: boolean }>("/plan/learning") });
  const qc = useQueryClient();
  const toast = useToast();
  const [upi, setUpi] = useState({ granted: false, pending: 0 });
  const [apps, setApps] = useState<string[]>([]);
  const [sms, setSms] = useState({ granted: false, enabled: false });
  const [credits, setCredits] = useState(true);
  const [trusted, setTrusted] = useState<string[]>([]);
  const [foundAt, setFoundAt] = useState<string | null>(null);
  const [pkgInput, setPkgInput] = useState("");
  const [diag, setDiag] = useState<{ log: UpiLogEntry[]; connectedAt: number; trustedSenders?: string[] }>({ log: [], connectedAt: 0 });
  const [pw, setPw] = useState("");
  const [srv, setSrv] = useState<{ ok: boolean; message: string } | null>(null);
  const [srvBusy, setSrvBusy] = useState(false);
  const [phoneIps, setPhoneIps] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [pin, setPin] = useState<PhonePin | null>(null);
  const [naming, setNaming] = useState<Naming>(null);
  // your password was used to hand a phone that recorded for you to another account (last 30 days)
  const handovers = useQuery({ queryKey: ["phone-handovers"], queryFn: () => api.get<{ handovers: string[] }>("/upi/phone-handovers") });

  const refreshUpi = () => Promise.all([upiAccess(), pendingUpiCount(), upiDiagnostics(), allowedApps(), smsStatus(), creditsEnabled(), phonePin()]).then(([granted, pending, d, a, sm, cr, pn]) => { setUpi({ granted, pending }); setDiag(d); setTrusted(d.trustedSenders); setApps(a); setSms(sm); setCredits(cr); setPin(pn); });
  // capture settings belong to the account this phone records for (the phone enforces this too)
  const locked = !!pin?.pinned && !pin.mine;
  const turnOnSms = async () => { try { const r = await enableSms(); setSms(r); toast(r.enabled ? "Bank SMS capture is on" : "Permission was not granted", r.enabled ? "ok" : "err"); } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not enable SMS capture", "err"); } };
  // turning capture on links the phone to you first (a name is required), unless it already records for you
  const afterClaim = async (why: Naming) => { if (why === "notif") await openUpiSettings(); else if (why === "sms") await turnOnSms(); refreshUpi(); };
  useEffect(() => {
    if (!isNative) return;
    refreshUpi();
    Native.getLocalAddresses().then((r) => setPhoneIps(r.addresses.filter((a) => !/^(rmnet|ccmni|v4-rmnet|ppp|tun|dummy|clat)/i.test(a.name)).map((a) => `${a.address} (${a.name})`).join(", "))).catch(() => {});
    const t = setInterval(refreshUpi, 4000); // live view while this screen is open
    return () => clearInterval(t);
  }, []);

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
  // Users don't get the raw capture log (an admin tool) - only the decisions FinTrack needs from them.
  const decisions = (() => {
    const seen = new Set<string>(), out: UpiLogEntry[] = [];
    for (const e of [...diag.log].reverse()) {
      const sender = senderOf(e.pkg);
      const needs = (sender && ["not_bank_sender", "captured_review_new_sender", "captured_in_review_new_sender"].includes(e.result) && !trusted.includes(sender))
        || (e.result === "unlisted_app" && !apps.includes(e.pkg));
      if (needs && !seen.has(e.pkg)) { seen.add(e.pkg); out.push(e); }
    }
    return out;
  })();

  return (
    <div className="space-y-5 max-w-3xl">
      <h1 className="font-display text-3xl font-semibold">Settings</h1>
      <Card className="space-y-3">
        <p className="text-sm text-muted">Signed in as <b className="text-text">{me.data?.email}</b></p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={me.data?.email_notifications ?? false} onChange={async (e) => { await api.patch("/auth/me", { email_notifications: e.target.checked }); qc.invalidateQueries({ queryKey: ["me"] }); }} /> Email me when a new month's recurring payments are ready</label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={me.data?.ai_enabled ?? false} onChange={async (e) => { await api.patch("/auth/me", { ai_enabled: e.target.checked }); qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["ai-status"] }); }} />
          <span>Use the AI assistant <span className="text-muted">(chat, budget explanations, smarter import mapping). Your questions and the figures needed to answer them - totals, categories, amounts, dates and notes of matching transactions, never account numbers, UPI IDs or your e-mail - are sent to the AI provider configured on the server (Google Gemini or Groq). On free plans the provider may use this data to improve its services. Off = basic answers computed on the server only.</span></span></label>
        <div className="flex flex-wrap gap-2"><Link to="/compare"><Btn variant="soft">Compare before you buy</Btn></Link><Link to="/import"><Btn variant="soft">Import a file</Btn></Link><Btn variant="soft" onClick={() => logout()}>Log out</Btn>
          <Btn variant="soft" onClick={async () => { try { await api.post("/auth/logout-all"); } catch { /* signed out anyway */ } logout(); }}>Log out on all devices</Btn>
          {me.data?.is_admin && <Link to="/admin"><Btn variant="soft">Admin tools</Btn></Link>}</div>
        {boot.data?.available && (
          <details className="text-sm"><summary className="cursor-pointer text-muted">I'm the administrator of this server</summary>
            <div className="mt-2 space-y-2">
              <p className="text-xs text-muted">Enter the ADMIN_BOOTSTRAP_TOKEN from the server settings and your password (at least 12 characters). This works only until the first administrator exists - remove the token from the server afterwards.</p>
              <Input value={claim.token} onChange={(e) => setClaim({ ...claim, token: e.target.value })} placeholder="Admin code" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="Admin code" />
              <Input type="password" value={claim.password} onChange={(e) => setClaim({ ...claim, password: e.target.value })} placeholder="Your password" aria-label="Your password" />
              <Btn variant="soft" disabled={!claim.token || !claim.password} onClick={async () => { try { await api.post("/admin/claim", claim); setClaim({ token: "", password: "" }); toast("You are now the administrator - remove ADMIN_BOOTSTRAP_TOKEN from the server", "ok"); qc.invalidateQueries(); } catch (e) { toast(e instanceof ApiError ? e.message : "Failed", "err"); } }}>Become administrator</Btn>
            </div></details>
        )}
      </Card>

      {!!handovers.data?.handovers.length && (
        <Card className="space-y-2 border-high/40">
          <h2 className="font-display text-lg">A phone stopped recording your payments</h2>
          <p className="text-sm text-muted">On <b className="text-text">{handovers.data.handovers.map((t) => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })).join(", ")}</b>, your email and password were used on a phone that recorded your payments, to make it record for another FinTrack account instead. Payments that were already waiting there stayed yours.</p>
          <p className="text-xs text-muted">If that wasn't you, someone knows your password: use "Log out on all devices" above and ask the administrator of your FinTrack server for help. This note disappears after 30 days.</p>
        </Card>
      )}

      {isNative && (
        <Card className="space-y-3">
          <h2 className="font-display text-lg">Server</h2>
          <p className="text-sm text-muted">Using <b className="text-text break-all">{getApiUrl()}</b>. If your PC gets a new IP address the app searches your Wi-Fi for it automatically and switches only after the new address proves it is the same FinTrack server (signed check) - another device pretending to be FinTrack never receives your sign-in. You can also search by hand.</p>
          <div className="flex flex-wrap gap-2">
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
          <p className="text-sm text-muted">Payments you make and money you receive are read automatically in the background once notification access is on - even when FinTrack is closed. Only the amount, direction, time and the other person's or merchant's name are kept; account numbers, UPI IDs, phone numbers and reference IDs are discarded on the phone. Captured payments are uploaded about once a minute while the app is open and every time you open it. "Upload now" just does it immediately.</p>
          <ThisPhone pin={pin} naming={naming} setNaming={setNaming} afterClaim={afterClaim} onChanged={refreshUpi} />
          <ul className="text-sm space-y-1">
            <li>Notification access: <b className={upi.granted ? "text-low" : "text-high"}>{upi.granted ? "on" : "off"}</b></li>
            <li>Capture service: <b className={diag.connectedAt ? "text-low" : "text-high"}>{diag.connectedAt ? `running (connected ${new Date(diag.connectedAt).toLocaleString("en-IN")})` : "not connected yet"}</b>{!diag.connectedAt && upi.granted && <span className="text-muted"> - switch notification access off and on again for FinTrack</span>}</li>
            <li>Waiting to upload: <b>{upi.pending}</b></li>
          </ul>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={credits} disabled={locked} onChange={async (e) => { try { setCredits(await setCreditsEnabled(e.target.checked)); } catch { toast("Could not change this setting", "err"); } }} />
            <span>Also log money received as income <span className="block text-xs text-muted">Salary, refunds, interest and UPI payments from people, from the same bank SMS and payment-app notifications. Payment requests, failed payments, offers, wallet/reward points and credit-card bill payments are never counted. A transfer between your own accounts waits for you to confirm. Captured income is used for your monthly income only if you haven't entered it yourself.</span></span></label>
          <div className="flex flex-wrap gap-2">
            {!upi.granted && !locked && <Btn onClick={() => (pin?.mine ? openUpiSettings() : setNaming("notif"))}>Turn on in Android settings</Btn>}
            <Btn variant="soft" onClick={async () => { try { const n = await syncUpi(); toast(n ? `${n} payment${n === 1 ? "" : "s"} uploaded` : "Nothing waiting to upload", n ? "ok" : "info"); qc.invalidateQueries(); } catch (e) { toast(e instanceof ApiError ? e.message : "Upload failed - check the server address on the login screen", "err"); } refreshUpi(); }}>Upload now</Btn>
          </div>
          <div className="space-y-2 rounded-2xl border border-line/60 p-3">
            <p className="text-sm font-medium">Bank SMS capture <span className={sms.enabled ? "text-low" : "text-muted"}>({sms.enabled ? "on" : "off"})</span></p>
            <p className="text-xs text-muted">For payment apps that show no notification. Uses Android's <b>receive-only</b> SMS permission: FinTrack can see new messages as they arrive but can never read your inbox. Messages from people, phone numbers and promotional senders are dropped untouched. Debit and credit alerts from banks on the built-in list (IDFC FIRST, SBI, HDFC, ICICI, Axis, Kotak and 40+ others) are recorded automatically from any of your accounts. A business sender that is not on the list is used only if the message looks like a real bank alert (masked account number + debit or credit wording), and its first message waits for you to confirm - tap "Always trust this sender" once if it is your bank. "Sent you money by mistake" texts from phone numbers are never read. Text is parsed in memory and never saved or logged; only the amount, direction, the other party's name and time are kept.</p>
            <div className="flex flex-wrap gap-2">
              {!sms.enabled
                ? <Btn disabled={locked} onClick={() => (pin?.mine ? turnOnSms() : setNaming("sms"))}>Turn on (asks for SMS permission)</Btn>
                : <Btn variant="soft" disabled={locked} onClick={async () => { try { setSms(await disableSms()); } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not change this setting", "err"); } }}>Turn off</Btn>}
            </div>
            {trusted.length > 0 && (
              <div className="space-y-1"><p className="text-xs text-muted">SMS senders you trust (in addition to the built-in bank list):</p>
                <ul className="text-xs space-y-1">{trusted.map((t) => <li key={t} className="flex items-center justify-between rounded-xl bg-ink/50 px-2.5 py-1.5">{t}{!locked && <button className="text-critical" onClick={async () => { await untrustSender(t); refreshUpi(); }} aria-label={`Stop trusting ${t}`}>Remove</button>}</li>)}</ul></div>
            )}
            {!sms.granted && !sms.enabled && <p className="text-xs text-muted">If Android does not show the permission prompt or the option is greyed out: Settings → Apps → FinTrack → ⋮ → Allow restricted settings, then try again.</p>}
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Payment apps FinTrack may read</p>
            <p className="text-xs text-muted">Built in: Google Pay, PhonePe, Paytm, BHIM, Amazon Pay, CRED and some bank apps. If you use another UPI or banking app, add it here (its Android package name, for example com.example.bank). In debug builds, payment apps FinTrack noticed but may not read appear under "Needs your decision" below.</p>
            {apps.length > 0 && <ul className="text-xs space-y-1">{apps.map((a) => <li key={a} className="flex items-center justify-between rounded-xl bg-ink/50 px-2.5 py-1.5">{a}{!locked && <button className="text-critical" onClick={async () => { await removeApp(a); refreshUpi(); }} aria-label={`Remove ${a}`}>Remove</button>}</li>)}</ul>}
            {!locked && <div className="flex gap-2">
              <Input value={pkgInput} onChange={(e) => setPkgInput(e.target.value)} placeholder="com.example.bank" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="Package name" />
              <Btn variant="soft" disabled={!pkgInput.trim()} onClick={async () => { try { await allowApp(pkgInput.trim()); setPkgInput(""); toast("App added"); refreshUpi(); } catch (e) { toast(e instanceof Error ? e.message : "Invalid package name", "err"); } }}>Add</Btn>
            </div>}
          </div>
          {decisions.length > 0 && !locked && (
            <div className="space-y-2 rounded-2xl border border-high/40 p-3">
              <p className="text-sm font-medium">Needs your decision</p>
              <ul className="text-xs space-y-2">{decisions.map((e) => {
                const sender = senderOf(e.pkg);
                return <li key={e.pkg} className="rounded-xl bg-ink/50 p-2 space-y-1.5">
                  <p><b>{sender ?? e.pkg}</b> - {RESULT_LABEL[e.result] ?? e.result}</p>
                  {sender
                    ? <Btn variant="soft" className="!py-1 !px-2.5 !text-xs" onClick={async () => { try { await trustSender(sender); toast("Sender trusted - its payments now count automatically"); refreshUpi(); } catch { toast("Could not trust this sender", "err"); } }}>Always trust this sender</Btn>
                    : <Btn variant="soft" className="!py-1 !px-2.5 !text-xs" onClick={async () => { try { await allowApp(e.pkg); toast("App allowed - make a payment to test"); refreshUpi(); } catch { toast("Could not allow this app", "err"); } }}>Allow this app</Btn>}
                </li>; })}</ul>
            </div>
          )}
        </Card>
      )}

      <Card className="space-y-3">
        <h2 className="font-display text-lg">Learning your categories</h2>
        <p className="text-sm text-muted">When you pick or change a spend's category (or import a file with categories), FinTrack remembers it for that receiver and learns your style, so new payments - including captured UPI payments - get <b className="text-text">your</b> category instead of a generic guess. Your own choices always come first; the built-in merchant list is only the fallback. Spends it categorised this way show a <span className="text-brand">✦</span> mark. This runs only on your FinTrack server, from your own data: nothing is sent anywhere, and nothing is learned from payments you never touched.</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={me.data?.learn_categories ?? true} onChange={async (e) => { await api.patch("/auth/me", { learn_categories: e.target.checked }); qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["learning"] }); }} /> Learn from my category choices</label>
        {learning.data && <p className="text-xs text-muted">Learned from <b className="text-text">{learning.data.labels}</b> of your choices · {learning.data.receivers} receivers remembered · {learning.data.model_ready ? "guessing for new receivers is on" : `guessing for new receivers starts after ${10} choices in 2+ categories`}</p>}
      </Card>

      <Card className="space-y-3">
        <h2 className="font-display text-lg">Your data</h2>
        <Btn variant="soft" onClick={downloadExport}>Download everything as JSON</Btn>
        {!confirmDel ? <Btn variant="danger" onClick={() => setConfirmDel(true)}>Delete my account and data</Btn> : (
          <div className="space-y-2"><p className="text-sm text-critical">This permanently deletes all your data. Enter your password to confirm.</p>
            <div className="flex gap-2"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Password" /><Btn variant="danger" onClick={del} disabled={!pw}>Delete</Btn></div></div>
        )}
      </Card>
    </div>
  );
}
