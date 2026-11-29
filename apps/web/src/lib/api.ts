// API client: bearer auth with silent refresh, plus an offline write queue for transaction mutations.
// Token storage: localStorage (works for web + Capacitor WebView). See docs/SECURITY.md for the trade-off vs httpOnly cookies.
export const DEFAULT_API_URL = ((import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000").replace(/\/+$/, "");
import { discoverServer, isPrivateLanUrl, portOf } from "./discover";
import { isNative } from "./native";
const K = { access: "ft_access", refresh: "ft_refresh", queue: "ft_queue", api: "ft_api_url", pin: "ft_server_key", account: "ft_account" };

/** The build-time address can be overridden inside the app (login screen -> Server settings), so a phone needs no rebuild. */
export const getApiUrl = () => (localStorage.getItem(K.api) || DEFAULT_API_URL).replace(/\/+$/, "");
export const setApiUrl = (u: string) => { const v = u.trim().replace(/\/+$/, ""); v && v !== DEFAULT_API_URL ? localStorage.setItem(K.api, v) : localStorage.removeItem(K.api); };

// ---- address memory + automatic recovery (IP changed, USB forwarding restored, emulator, ...)
const HIST = "ft_api_history";
const strip = (u: string) => u.trim().replace(/\/+$/, "");
const readHist = (): string[] => { try { return JSON.parse(localStorage.getItem(HIST) || "[]"); } catch { return []; } };
const remember = (url: string) => localStorage.setItem(HIST, JSON.stringify([url, ...readHist().filter((x) => x !== url)].slice(0, 6)));
const serverListeners = new Set<(url: string) => void>();
export const onServerChange = (fn: (url: string) => void) => { serverListeners.add(fn); return () => { serverListeners.delete(fn); }; };

async function probe(url: string, ms = 2500): Promise<boolean> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return (await fetch(`${url}/health`, { signal: ctl.signal })).ok; } catch { return false; } finally { clearTimeout(t); }
}
/** Addresses worth trying: the current one, ones that worked before, USB (localhost) and the emulator alias. */
export function candidateUrls(): string[] {
  const https = location.protocol === "https:";
  const all = [getApiUrl(), ...readHist(), "http://localhost:8000", "http://10.0.2.2:8000"].map(strip);
  return [...new Set(all)].filter((u) => !(https && u.startsWith("http://"))); // http is blocked from an https page
}
export async function probeAll(urls = candidateUrls()): Promise<{ url: string; ok: boolean }[]> {
  return Promise.all(urls.map(async (url) => ({ url, ok: await probe(url) })));
}
// ---- server identity: never send your session to a device that merely claims to be FinTrack
// The server signs a random challenge with a private key only it has (see apps/api/app/services/identity.py).
// After login the app pins that server's public key; before switching to any OTHER address automatically it checks
// that the new address can sign a fresh challenge with the pinned key.
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
export type Identity = "match" | "mismatch" | "unverifiable" | "unreachable";

async function fetchIdentity(url: string, ms = 3000): Promise<{ key: string; sig: string; nonce: string } | null | "old"> {
  const nonce = randomHex(32);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(`${url}/health/identity?nonce=${nonce}`, { signal: ctl.signal });
    if (r.status === 404) return "old"; // an older FinTrack API without identity support
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.key === "string" && typeof j.sig === "string" ? { key: j.key, sig: j.sig, nonce } : null;
  } catch { return null; } finally { clearTimeout(t); }
}

async function signedBy(keyB64: string, sigB64: string, nonce: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("spki", b64(keyB64), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64(sigB64), new TextEncoder().encode(`fintrack-identity:${nonce}`));
  } catch { return false; }
}

const canVerify = () => typeof crypto !== "undefined" && !!crypto.subtle;
export const pinnedKey = () => localStorage.getItem(K.pin);

/** Remember which server this session belongs to (called after login, and once for sessions from older versions). */
export async function pinServer(url = getApiUrl()): Promise<boolean> {
  if (!canVerify()) return false;
  const id = await fetchIdentity(url);
  if (!id || id === "old" || !(await signedBy(id.key, id.sig, id.nonce))) return false;
  localStorage.setItem(K.pin, id.key);
  return true;
}

/** Is the server at `url` the same server this session belongs to? */
export async function verifyServer(url: string): Promise<Identity> {
  const pin = pinnedKey();
  if (!pin || !canVerify()) return "unverifiable";
  const id = await fetchIdentity(url);
  if (id === null) return "unreachable";
  if (id === "old") return "unverifiable";
  return (await signedBy(pin, id.sig, id.nonce)) ? "match" : "mismatch";
}

let recovering: Promise<string | null> | null = null;
let lastRecoveryFail = 0;
let lastScan = 0;
async function recover(): Promise<string | null> {
  if (Date.now() - lastRecoveryFail < 15_000) return null;
  recovering ??= (async () => {
    const cur = getApiUrl();
    const results = await probeAll();
    if (results.find((r) => r.ok && r.url === cur)) return cur; // the current server is back: nothing to switch
    // another address answers: switch ONLY if it proves it is this session's server (never hand tokens to a stranger)
    for (const r of results.filter((x) => x.ok && x.url !== cur)) {
      if ((await verifyServer(r.url)) === "match") { setApiUrl(r.url); remember(r.url); serverListeners.forEach((f) => f(r.url)); return r.url; }
    }
    lastRecoveryFail = Date.now();
    // saved address is a LAN IP that no longer answers (PC got a new IP): scan the phone's subnet for the API
    if (isNative && isPrivateLanUrl(cur) && Date.now() - lastScan > 60_000) {
      lastScan = Date.now();
      const d = await discoverServer(portOf(cur));
      if (d.url && (await verifyServer(d.url)) === "match") { setApiUrl(d.url); remember(d.url); serverListeners.forEach((f) => f(d.url!)); return d.url; }
    }
    return null;
  })().finally(() => { recovering = null; });
  return recovering;
}

/** Calls GET /health and explains the most common reasons for failure. */
export async function testServer(url = getApiUrl()): Promise<{ ok: boolean; message: string }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`${url}/health`, { signal: ctl.signal });
    if (!r.ok) return { ok: false, message: `The server answered with HTTP ${r.status}. Is this the FinTrack API address?` };
    remember(url);
    return { ok: true, message: "Connected to the FinTrack server." };
  } catch (e) {
    const blocked = url.startsWith("http://") && location.protocol === "https:";
    const why = (e as Error).name === "AbortError" ? "Timed out." : "Request failed.";
    return {
      ok: false,
      message: `${why} Could not reach ${url}. ` + (blocked
        ? "This build only allows https:// servers - use an https address, or rebuild with npm run android:dev. "
        : "Check: the API is running with --host 0.0.0.0; phone and PC are on the same Wi-Fi; the PC firewall allows port 8000; the address uses your PC's Wi-Fi IP (not localhost or 10.0.2.2, which only work on the emulator); the API's CORS_ORIGINS includes http://localhost."),
    };
  } finally { clearTimeout(t); }
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public errors?: { field: string; message: string }[]) { super(message); }
}
export class QueuedOffline extends Error { constructor() { super("Saved offline - will sync when you're back online"); } }

const listeners = new Set<() => void>();
export const onAuthChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const emit = () => listeners.forEach((f) => f());

export const hasSession = () => !!localStorage.getItem(K.refresh);
export function setTokens(access: string, refresh: string) { localStorage.setItem(K.access, access); localStorage.setItem(K.refresh, refresh); emit(); }
/** Signs out on this device. Payments captured on the phone stay linked to this account and upload at its next login. */
export function logout() {
  for (const k of [K.access, K.refresh, K.queue, K.account, K.pin]) localStorage.removeItem(k);
  emit();
}
/** The signed-in account's stable random id (links the phone's capture queue to it). */
export const cachedAccountId = () => localStorage.getItem(K.account);
export const cacheAccountId = (id: string) => localStorage.setItem(K.account, id);

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  const rt = localStorage.getItem(K.refresh);
  if (!rt) return false;
  refreshing ??= fetch(`${getApiUrl()}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: rt }) })
    .then(async (r) => { if (!r.ok) return false; const d = await r.json(); localStorage.setItem(K.access, d.access_token); localStorage.setItem(K.refresh, d.refresh_token); return true; })
    .catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}

const seen = new Set<string>();
async function raw(method: string, path: string, body?: unknown, form?: FormData, retry = true, recovered = false): Promise<Response> {
  const headers: Record<string, string> = {};
  const at = localStorage.getItem(K.access);
  if (at) headers.Authorization = `Bearer ${at}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${getApiUrl()}${path}`, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  } catch (e) {
    // network failure: look for a working address once (and retry the request there) before giving up
    if (e instanceof TypeError && !recovered && (await recover())) return raw(method, path, body, form, retry, true);
    throw e;
  }
  const cur = getApiUrl();
  if (!seen.has(cur) && res.status < 500) { seen.add(cur); remember(cur); }
  if (res.status === 401 && retry && !path.startsWith("/auth/")) {
    if (await refresh()) return raw(method, path, body, form, false);
    logout();
  }
  return res;
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, typeof data.detail === "string" ? data.detail : "Something went wrong", data.errors);
  return data as T;
}

interface Queued { method: string; path: string; body?: unknown }
const readQ = (): Queued[] => { try { return JSON.parse(localStorage.getItem(K.queue) || "[]"); } catch { return []; } };
const writeQ = (q: Queued[]) => localStorage.setItem(K.queue, JSON.stringify(q.slice(-500)));
export const queuedCount = () => readQ().length;

export async function flushQueue(): Promise<number> {
  const q = readQ();
  let done = 0;
  for (const item of q) {
    try {
      const r = await raw(item.method, item.path, item.body);
      if (r.status >= 500) break; // server trouble: retry later
      done++; // success or a permanent 4xx (dropped so the queue can't get stuck)
    } catch { break; }
  }
  writeQ(q.slice(done));
  return done;
}

export const api = {
  get: <T>(path: string) => raw("GET", path).then((r) => parse<T>(r)),
  post: <T>(path: string, body?: unknown) => raw("POST", path, body ?? {}).then((r) => parse<T>(r)),
  put: <T>(path: string, body?: unknown) => raw("PUT", path, body ?? {}).then((r) => parse<T>(r)),
  patch: <T>(path: string, body?: unknown) => raw("PATCH", path, body ?? {}).then((r) => parse<T>(r)),
  del: <T>(path: string) => raw("DELETE", path).then((r) => parse<T>(r)),
  upload: <T>(path: string, form: FormData) => raw("POST", path, undefined, form).then((r) => parse<T>(r)),
  /** Transaction writes survive offline: network failure -> queued (idempotent via client UUID) -> replayed later. */
  async write<T>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
    try {
      return await parse<T>(await raw(method, path, body));
    } catch (e) {
      if (e instanceof TypeError) { writeQ([...readQ(), { method, path, body }]); throw new QueuedOffline(); }
      throw e;
    }
  },
};

export async function downloadExport() {
  const data = await api.get<unknown>("/account/export");
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: "fintrack-export.json" }).click();
  URL.revokeObjectURL(url);
}
