// API client: bearer auth with silent refresh, plus an offline write queue for transaction mutations.
// Token storage: localStorage (works for web + Capacitor WebView). See docs/SECURITY.md for the trade-off vs httpOnly cookies.
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";
const K = { access: "ft_access", refresh: "ft_refresh", queue: "ft_queue" };

export class ApiError extends Error {
  constructor(public status: number, message: string, public errors?: { field: string; message: string }[]) { super(message); }
}
export class QueuedOffline extends Error { constructor() { super("Saved offline - will sync when you're back online"); } }

const listeners = new Set<() => void>();
export const onAuthChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const emit = () => listeners.forEach((f) => f());

export const hasSession = () => !!localStorage.getItem(K.refresh);
export function setTokens(access: string, refresh: string) { localStorage.setItem(K.access, access); localStorage.setItem(K.refresh, refresh); emit(); }
export function logout() { localStorage.removeItem(K.access); localStorage.removeItem(K.refresh); localStorage.removeItem(K.queue); emit(); }

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  const rt = localStorage.getItem(K.refresh);
  if (!rt) return false;
  refreshing ??= fetch(`${API_URL}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: rt }) })
    .then(async (r) => { if (!r.ok) return false; const d = await r.json(); localStorage.setItem(K.access, d.access_token); localStorage.setItem(K.refresh, d.refresh_token); return true; })
    .catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}

async function raw(method: string, path: string, body?: unknown, form?: FormData, retry = true): Promise<Response> {
  const headers: Record<string, string> = {};
  const at = localStorage.getItem(K.access);
  if (at) headers.Authorization = `Bearer ${at}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API_URL}${path}`, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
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
