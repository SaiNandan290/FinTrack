// Device-side actions for "Compare before you buy": receiving Share -> FinTrack, copying the item name and opening
// the other apps. Shared text lives only in memory here until the Compare page takes it.
import { cleanQuery, type Target, targetUrl } from "./compare";
import { isNative, Native } from "./native";

export interface Incoming { text: string; pictureOnly: boolean }
let incoming: Incoming | null = null;

/** Called by the app shell when Android hands FinTrack something shared from another app. */
export async function receiveShare(): Promise<boolean> {
  if (!isNative) return false;
  try {
    const r = await Native.takeShare();
    if (r.text) incoming = { text: r.text, pictureOnly: false };
    else if (r.pictureOnly) incoming = { text: "", pictureOnly: true }; // a picture with no name or link attached
    else return false;
    return true;
  } catch { return false; }
}

/** The Compare page takes the shared text once; it is then forgotten. */
export function takeIncoming(): Incoming | null {
  const t = incoming;
  incoming = null;
  return t;
}

/** "Show FinTrack when sharing pictures" (Android only; off by default). */
export async function pictureShareEnabled(): Promise<boolean | null> {
  if (!isNative) return null;
  try { return (await Native.getPictureShare()).enabled; } catch { return null; }
}
export const setPictureShare = async (enabled: boolean) => (await Native.setPictureShare({ enabled })).enabled;

export function onShare(cb: () => void): () => void {
  if (!isNative) return () => {};
  let handle: { remove: () => Promise<void> } | undefined;
  let gone = false;
  Native.addListener("shareReceived", cb).then((h) => { if (gone) void h.remove(); else handle = h; }).catch(() => {});
  return () => { gone = true; void handle?.remove(); };
}

export async function copyName(query: string): Promise<boolean> {
  const q = cleanQuery(query);
  if (!q) return false;
  try { await navigator.clipboard.writeText(q); return true; } catch { /* fall back below */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = q; ta.setAttribute("readonly", ""); ta.style.position = "absolute"; ta.style.left = "-9999px";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

/** Opens the same search in another app (phone: the app itself when installed; website: a new tab). */
export async function openTarget(t: Target, query: string): Promise<"app" | "app_home" | "browser"> {
  const url = targetUrl(t, query);
  await copyName(query);
  if (isNative) return (await Native.openApp({ app: t.id, url })).opened;
  window.open(url, "_blank", "noopener,noreferrer");
  return "browser";
}
