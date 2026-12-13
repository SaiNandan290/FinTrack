// Bridge to the native Android plugin (apps/web/android-plugin). On web/desktop every call is a safe no-op.
import { App } from "@capacitor/app";
import { api, cacheAccountId, cachedAccountId, hasSession, onAuthChange, pinnedKey } from "./api";
import type { UpiLogEntry } from "./native";

import { isNative, Native } from "./native";
import { cleanPhoneName } from "./phoneName";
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
// ---- "This phone": the ONE account this phone records payments for (the pin). It is set when an account turns capture
// on, and does not follow whoever signs in. Rules and storage are on the phone (CapturePin.java / UpiStore.java).
export type PhonePin = { pinned: boolean; mine: boolean; name: string; since: number; captureOn: boolean; server?: string; pinId?: string };
export async function phonePin(): Promise<PhonePin | null> {
  if (!isNative || !owner) return null;
  try { return await Native.getPin({ owner }); } catch { return null; }
}
const signedIn = () => { if (!owner) throw new Error("Sign in again"); return owner; };
/** Record this phone's payments for the signed-in account (no account holds it yet), or rename it (you hold it). */
export async function claimPhone(name: string): Promise<void> {
  const cleaned = cleanPhoneName(name);
  if (!cleaned) throw new Error(BAD_NAME);
  await Native.claimPin({ owner: signedIn(), name: cleaned, server: pinnedKey() ?? "" });
}
const BAD_NAME = "Use 1-30 letters, numbers or spaces - no email address or phone number";
/** The phone link remembers the (verified) server it was made on; a switch confirmed by any other server is refused
 *  here and again on the phone, so pointing the app at a server that always says "yes" doesn't work. */
async function currentOther(me: string) {
  const cur = await Native.getPin({ owner: me });
  if (!cur.pinned || cur.mine || !cur.pinId) throw new Error("This phone's account changed - reopen Settings");
  const server = pinnedKey() ?? "";
  if (cur.server && cur.server !== server) throw new Error("This phone records for an account on a different FinTrack server - switch back to that server to change it");
  return { from: cur.pinId, server };
}
/** Move the phone from its current account to the signed-in one. The server checks the CURRENT account's email and
 *  password first (nothing is stored); payments already waiting for that account stay with it. */
export async function handOverPhone(email: string, password: string, name: string): Promise<void> {
  const me = signedIn();
  const cleaned = cleanPhoneName(name);
  if (!cleaned) throw new Error(BAD_NAME);
  const { from, server } = await currentOther(me);
  await api.post("/upi/phone-handover", { email: email.trim(), password, account_id: from });
  await Native.handOverPin({ owner: me, from, name: cleaned, server });
}
/** The account this phone records for was deleted (e.g. from the PC): the server confirms it no longer exists. */
export async function takeOrphanPhone(name: string): Promise<void> {
  const me = signedIn();
  const cleaned = cleanPhoneName(name);
  if (!cleaned) throw new Error(BAD_NAME);
  const { from, server } = await currentOther(me);
  await api.post("/upi/phone-orphan", { account_id: from });
  await Native.handOverPin({ owner: me, from, name: cleaned, server });
}
/** "Stop recording on this phone": your waiting payments stay yours; new ones wait for the next account that turns capture on. */
export async function releasePhone(): Promise<void> { await Native.releasePin({ owner: signedIn() }); }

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
