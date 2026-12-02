// Bridge to the native Android plugin (apps/web/android-plugin). On web/desktop every call is a safe no-op.
import { App } from "@capacitor/app";
import { api, cacheAccountId, cachedAccountId, hasSession, onAuthChange } from "./api";
import type { UpiLogEntry } from "./native";

import { isNative, Native } from "./native";
export { isNative };
export type { UpiEvent, UpiLogEntry, SmsTestResult } from "./native";

// ---- the capture queue on the phone is linked to the signed-in account (its random account_id, never the e-mail)
let owner: string | null = cachedAccountId();
onAuthChange(() => { if (!hasSession()) owner = null; });

/** Called after sign-in: from now on, captured payments belong to this account, and only its own queue is uploaded. */
export async function linkUpiAccount(accountId: string): Promise<void> {
  owner = accountId;
  cacheAccountId(accountId);
  if (isNative) await Native.setOwner({ owner: accountId }).catch(() => {});
}
/** After the account is deleted: drop anything still queued for it on this phone. */
export async function forgetUpiAccount(accountId: string): Promise<void> {
  if (isNative) await Native.purgeOwner({ owner: accountId }).catch(() => {});
}

export async function upiAccess(): Promise<boolean> {
  if (!isNative) return false;
  try { return (await Native.isAccessGranted()).granted; } catch { return false; }
}
export const openUpiSettings = () => (isNative ? Native.openAccessSettings() : Promise.resolve());
export async function pendingUpiCount(): Promise<number> {
  if (!isNative || !owner) return 0;
  try { return (await Native.getPending({ owner })).events.length; } catch { return 0; }
}

export async function upiDiagnostics(): Promise<{ log: UpiLogEntry[]; connectedAt: number; trustedSenders: string[] }> {
  if (!isNative) return { log: [], connectedAt: 0, trustedSenders: [] };
  try { const d = await Native.getDiagnostics(); return { ...d, trustedSenders: d.trustedSenders ?? [] }; } catch { return { log: [], connectedAt: 0, trustedSenders: [] }; }
}
export async function allowedApps(): Promise<string[]> {
  if (!isNative) return [];
  try { return (await Native.getAllowedApps()).apps; } catch { return []; }
}
export const allowApp = (pkg: string) => Native.allowApp({ pkg });
export const removeApp = (pkg: string) => Native.removeApp({ pkg });
export const testSms = (text: string, sender?: string) => Native.testSms({ text, ...(sender?.trim() ? { sender: sender.trim() } : {}) });
export const trustSender = (sender: string) => Native.trustSender({ sender });
export const untrustSender = (sender: string) => Native.untrustSender({ sender });
export type SmsState = { granted: boolean; enabled: boolean };
export async function smsStatus(): Promise<SmsState> {
  if (!isNative) return { granted: false, enabled: false };
  try { return await Native.getSmsStatus(); } catch { return { granted: false, enabled: false }; }
}
/** Asks for the receive-only SMS permission, then switches bank-SMS capture on. */
export async function enableSms(): Promise<SmsState> {
  const r = await Native.requestSmsPermission();
  return r.granted ? Native.setSmsEnabled({ enabled: true }) : r;
}
export const disableSms = (): Promise<SmsState> => Native.setSmsEnabled({ enabled: false });
/** Log money received as income (on by default; uses the same SMS / notification access - no extra permission). */
export async function creditsEnabled(): Promise<boolean> {
  if (!isNative) return false;
  try { return (await Native.getCredits()).enabled; } catch { return true; }
}
export const setCreditsEnabled = async (enabled: boolean): Promise<boolean> => (await Native.setCreditsEnabled({ enabled })).enabled;
export const clearUpiLog = () => (isNative ? Native.clearLog().catch(() => {}) : Promise.resolve());

/** Upload redacted events captured natively; clear them from the device queue only after the server accepted them. */
export async function syncUpi(): Promise<number> {
  const me = owner;
  if (!isNative || !me) return 0; // not signed in (or account not known yet): nothing leaves the phone
  const { events } = await Native.getPending({ owner: me });
  if (!events.length) return 0;
  for (let i = 0; i < events.length; i += 100) {
    if (owner !== me) break; // signed out / switched account mid-upload
    const chunk = events.slice(i, i + 100);
    await api.post("/upi/ingest", { events: chunk });
    await Native.clearPending({ owner: me, ids: chunk.map((e) => e.id) });
  }
  return events.length;
}

export function watchUpi(onSynced: (n: number) => void): () => void {
  if (!isNative) return () => {};
  const run = () => syncUpi().then((n) => n && onSynced(n)).catch(() => {});
  run();
  const timer = setInterval(run, 60_000);
  const sub = App.addListener("appStateChange", (s) => { if (s.isActive) run(); });
  return () => { clearInterval(timer); sub.then((h) => h.remove()); };
}
