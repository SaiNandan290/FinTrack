import { useState } from "react";
import { api, ApiError, candidateUrls, getApiUrl, pinServer, probeAll, setApiUrl, setTokens, testServer } from "../lib/api";
import { Btn, Field, Input } from "../components/ui";
import { describeDiscovery, discoverServer, portOf } from "../lib/discover";
import { isNative } from "../lib/native";

export default function Auth() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState(getApiUrl());
  const [serverMsg, setServerMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [showServer, setShowServer] = useState(false);
  const [finding, setFinding] = useState(false);
  const [tried, setTried] = useState<{ url: string; ok: boolean }[]>([]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const t = await api.post<{ access_token: string; refresh_token: string }>(`/auth/${mode}`, { email, password });
      await pinServer().catch(() => false); // remember this server's identity (protects automatic reconnects)
      setTokens(t.access_token, t.refresh_token);
    } catch (e) {
      if (e instanceof ApiError) setErr(e.errors?.[0]?.message ?? e.message);
      else { setErr(`Can't reach the server at ${getApiUrl()}.`); setShowServer(true); }
    } finally { setBusy(false); }
  }

  return (
    <div className="min-h-dvh grid place-items-center p-5 safe-top">
      <div className="w-full max-w-sm space-y-8">
        <div className="space-y-3">
          <img src="/icon.svg" alt="" className="size-14" />
          <h1 className="font-display text-4xl font-semibold leading-tight">Know where every rupee goes.</h1>
          <p className="text-muted">Track spends, rank them by priority, and let FinTrack show what to trim to hit your savings goals.</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Password" hint={mode === "register" ? "At least 8 characters" : undefined}>
            <Input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {err && <p className="text-sm text-critical" role="alert">{err}</p>}
          <Btn type="submit" className="w-full" disabled={busy}>{busy ? "One moment…" : mode === "login" ? "Log in" : "Create account"}</Btn>
        </form>
        <details open={showServer} onToggle={(e) => setShowServer((e.target as HTMLDetailsElement).open)} className="rounded-2xl border border-line/60 p-3 text-sm">
          <summary className="cursor-pointer text-muted">Server settings</summary>
          <div className="mt-3 space-y-2">
            <Input value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://your-api.example.com" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="Server address" />
            <div className="flex gap-2">
              <Btn type="button" variant="soft" className="!py-2" onClick={async () => {
                setServerMsg({ ok: true, message: "Testing…" }); setTried([]);
                const r = await testServer(server.trim().replace(/\/+$/, ""));
                setServerMsg(r);
                if (!r.ok) setTried(await probeAll([...new Set([server.trim().replace(/\/+$/, ""), ...candidateUrls()])]));
              }}>Test connection</Btn>
              {isNative && <Btn type="button" variant="soft" className="!py-2" disabled={finding} onClick={async () => {
                setFinding(true); setTried([]); setServerMsg({ ok: true, message: "Scanning your Wi-Fi for the FinTrack server… (about 5 seconds)" });
                const port = portOf(server || getApiUrl());
                const d = await discoverServer(port);
                if (d.url) { setApiUrl(d.url); setServer(getApiUrl()); }
                setServerMsg({ ok: !!d.url, message: describeDiscovery(d, port) }); setFinding(false);
              }}>{finding ? "Scanning…" : "Find my PC"}</Btn>}
              <Btn type="button" variant="soft" className="!py-2" onClick={() => { setApiUrl(server); setServer(getApiUrl()); setServerMsg({ ok: true, message: `Saved. Using ${getApiUrl()}` }); }}>Save</Btn>
            </div>
            {serverMsg && <p className={`text-xs ${serverMsg.ok ? "text-low" : "text-high"}`}>{serverMsg.message}</p>}
            {tried.length > 0 && (
              <ul className="text-xs space-y-1">
                <li className="text-muted">Addresses tried:</li>
                {tried.map((t) => (
                  <li key={t.url} className="flex items-center justify-between gap-2"><span className={t.ok ? "text-low" : "text-muted"}>{t.ok ? "✓" : "✗"} {t.url}</span>
                    {t.ok && <button type="button" className="underline text-brand" onClick={() => { setApiUrl(t.url); setServer(getApiUrl()); setServerMsg({ ok: true, message: `Using ${t.url}` }); setTried([]); }}>Use this</button>}</li>
                ))}
              </ul>
            )}
            {isNative && <p className="text-xs text-muted">On a phone, use your PC's Wi-Fi address, e.g. http://192.168.1.20:8000 (development build) or an https:// address.</p>}
          </div>
        </details>
        <button className="text-sm text-muted hover:text-text" onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(""); }}>
          {mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}
        </button>
      </div>
    </div>
  );
}
