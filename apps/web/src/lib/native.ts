// Single registration of the native plugin, shared by upi.ts and discover.ts.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export interface UpiLogEntry { ts: number; pkg: string; result: string }
export type ReviewReason = "new_sender" | "unclear_wording" | "possible_duplicate" | "possible_self_transfer";
export type CreditHint = "refund" | "cashback" | "salary" | "interest";
export interface UpiEvent { id: string; amount: number; timestamp: string; merchant: string | null; mode: "UPI" | "NEFT" | "IMPS" | "RTGS" | "NETBANKING" | "CREDIT_CARD" | "DEBIT_CARD" | "AUTOPAY" | "ATM" | "OTHER"; channel?: "notification" | "sms"; review?: ReviewReason; direction?: "debit" | "credit"; hint?: CreditHint }
export interface SmsTestResult {
  result: string; masked: string; amount?: number; receiver?: string; rrnFound?: boolean; direction?: "debit" | "credit"; hint?: CreditHint; mode?: string;
  sender?: "known" | "new" | "not_bank" | "ignored"; review?: ReviewReason;
}
export interface NativeApi {
  isAccessGranted(): Promise<{ granted: boolean }>;
  openAccessSettings(): Promise<void>;
  setOwner(o: { owner: string }): Promise<void>;
  getPending(o: { owner: string }): Promise<{ events: UpiEvent[] }>;
  clearPending(o: { owner: string; ids: string[] }): Promise<void>;
  purgeOwner(o: { owner: string }): Promise<void>;
  getPin(o: { owner: string }): Promise<{ pinned: boolean; mine: boolean; name: string; since: number; captureOn: boolean; server?: string; pinId?: string }>;
  claimPin(o: { owner: string; name: string; server: string }): Promise<void>;
  handOverPin(o: { owner: string; from: string; name: string; server: string }): Promise<void>;
  releasePin(o: { owner: string }): Promise<void>;
  getDiagnostics(): Promise<{ log: UpiLogEntry[]; connectedAt: number; trustedSenders?: string[] }>;
  clearLog(): Promise<void>;
  getAllowedApps(): Promise<{ apps: string[] }>;
  allowApp(o: { pkg: string }): Promise<void>;
  removeApp(o: { pkg: string }): Promise<void>;
  trustSender(o: { sender: string }): Promise<void>;
  untrustSender(o: { sender: string }): Promise<void>;
  testSms(o: { text: string; sender?: string }): Promise<SmsTestResult>;
  getSmsStatus(): Promise<{ granted: boolean; enabled: boolean }>;
  requestSmsPermission(): Promise<{ granted: boolean; enabled: boolean }>;
  setSmsEnabled(o: { enabled: boolean }): Promise<{ granted: boolean; enabled: boolean }>;
  getCredits(): Promise<{ enabled: boolean }>;
  setCreditsEnabled(o: { enabled: boolean }): Promise<{ enabled: boolean }>;
  getLocalAddresses(): Promise<{ addresses: { name: string; address: string }[] }>;
  takeShare(): Promise<{ text?: string; pictureOnly?: boolean }>;
  getPictureShare(): Promise<{ enabled: boolean }>;
  setPictureShare(o: { enabled: boolean }): Promise<{ enabled: boolean }>;
  openApp(o: { app: string; url: string }): Promise<{ opened: "app" | "app_home" | "browser" }>;
  addListener(event: "shareReceived", cb: () => void): Promise<PluginListenerHandle>;
}
export const Native = registerPlugin<NativeApi>("UpiQueue");
export const isNative = Capacitor.isNativePlatform();
