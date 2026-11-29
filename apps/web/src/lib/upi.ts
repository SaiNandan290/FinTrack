// Bridge to the native Android plugin (apps/web/android-plugin). On web/desktop every call is a safe no-op.
import { App } from "@capacitor/app";
import { api } from "./api";
import type { UpiEvent, UpiLogEntry } from "./native";

import { isNative, Native } from "./native";
export { isNative };
export type { UpiEvent, UpiLogEntry } from "./native";

export async function upiAccess(): Promise<boolean> {
  if (!isNative) return false;
  try { return (await Native.isAccessGranted()).granted; } catch { return false; }
}
export const openUpiSettings = () => (isNative ? Native.openAccessSettings() : Promise.resolve());
export async function pendingUpiCount(): Promise<number> {
  if (!isNative) return 0;
  try { return (await Native.getPending()).events.length; } catch { return 0; }
}

export async function upiDiagnostics(): Promise<{ log: UpiLogEntry[]; connectedAt: number }> {
  if (!isNative) return { log: [], connectedAt: 0 };
  try { return await Native.getDiagnostics(); } catch { return { log: [], connectedAt: 0 }; }
}
export async function allowedApps(): Promise<string[]> {
  if (!isNative) return [];
  try { return (await Native.getAllowedApps()).apps; } catch { return []; }
}
export const allowApp = (pkg: string) => Native.allowApp({ pkg });
export const removeApp = (pkg: string) => Native.removeApp({ pkg });
export const testSms = (text: string) => Native.testSms({ text });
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
export const clearUpiLog = () => (isNative ? Native.clearLog().catch(() => {}) : Promise.resolve());

/** Upload redacted events captured natively; clear them from the device queue only after the server accepted them. */
export async function syncUpi(): Promise<number> {
  if (!isNative) return 0;
  const { events } = await Native.getPending();
  if (!events.length) return 0;
  for (let i = 0; i < events.length; i += 100) {
    const chunk = events.slice(i, i + 100);
    await api.post("/upi/ingest", { events: chunk });
    await Native.clearPending({ ids: chunk.map((e) => e.id) });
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
