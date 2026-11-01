import { useState } from "react";
import { api, ApiError, setTokens } from "../lib/api";
import { Btn, Field, Input } from "../components/ui";

export default function Auth() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const t = await api.post<{ access_token: string; refresh_token: string }>(`/auth/${mode}`, { email, password });
      setTokens(t.access_token, t.refresh_token);
    } catch (e) {
      setErr(e instanceof ApiError ? (e.errors?.[0]?.message ?? e.message) : "Can't reach the server. Check your connection.");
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
        <button className="text-sm text-muted hover:text-text" onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(""); }}>
          {mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}
        </button>
      </div>
    </div>
  );
}
