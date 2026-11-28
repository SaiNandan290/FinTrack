// Finds the FinTrack API on the phone's own Wi-Fi/USB-tether subnet, so a changed PC IP needs no rebuild or typing.
import { isNative, Native } from "./native";

export interface Discovery {
  url: string | null;
  subnets: string[];
  hits: string[];            // hosts that answered on the port at all
  corsBlocked: string | null; // a server answered but the app is not allowed to read it
  httpsBlocked: boolean;
  phone: LocalAddr[];         // this phone's own addresses (cellular excluded)
}
export interface LocalAddr { name: string; address: string }

const PRIVATE = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/;
const CELLULAR = /^(rmnet|ccmni|v4-rmnet|ppp|tun|dummy|clat)/i;

export const isPrivateLanUrl = (url: string) => { try { const u = new URL(url); return u.protocol === "http:" && PRIVATE.test(u.hostname); } catch { return false; } };
export const portOf = (url: string) => { try { return Number(new URL(url).port) || 8000; } catch { return 8000; } };

async function timed(url: string, init: RequestInit, ms: number): Promise<Response | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } catch { return null; } finally { clearTimeout(t); }
}

async function pool(items: string[], limit: number, fn: (x: string) => Promise<boolean>): Promise<string[]> {
  const found: string[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const x = items[i++]; if (await fn(x)) found.push(x); }
  }));
  return found;
}

const deviceAddresses = async (): Promise<LocalAddr[]> => (isNative ? (await Native.getLocalAddresses().catch(() => ({ addresses: [] }))).addresses : []);

export async function discoverServer(port = 8000, getAddresses: () => Promise<LocalAddr[]> = deviceAddresses): Promise<Discovery> {
  const out: Discovery = { url: null, subnets: [], hits: [], corsBlocked: null, httpsBlocked: false, phone: [] };
  if (location.protocol === "https:") { out.httpsBlocked = true; return out; } // http probes are blocked from an https page
  const mine = (await getAddresses()).filter((a) => PRIVATE.test(a.address) && !CELLULAR.test(a.name));
  const subnets = [...new Set(mine.map((a) => a.address.split(".").slice(0, 3).join(".")))];
  out.subnets = subnets;
  out.phone = mine;
  const own = new Set(mine.map((a) => a.address));
  const hosts = subnets.flatMap((p) => Array.from({ length: 254 }, (_, k) => `${p}.${k + 1}`)).filter((h) => !own.has(h));

  // phase 1: who answers on this port at all? (no-cors: works even if CORS is misconfigured)
  out.hits = await pool(hosts, 48, async (h) => (await timed(`http://${h}:${port}/health`, { mode: "no-cors" }, 900)) !== null);

  // phase 2: is it FinTrack, and may this app read it?
  for (const h of out.hits.slice(0, 6)) {
    const r = await timed(`http://${h}:${port}/health`, {}, 3000);
    if (!r) { out.corsBlocked ??= h; continue; }
    try { const j = await r.json(); if (r.ok && j.app === "fintrack") { out.url = `http://${h}:${port}`; return out; } } catch { /* not our API */ }
  }
  return out;
}

export function describeDiscovery(d: Discovery, port: number): string {
  if (d.url) return `Found your PC at ${d.url}.`;
  if (d.httpsBlocked) return "This build only allows https:// servers, so it cannot scan your Wi-Fi. Rebuild with: npm run android:dev";
  if (!d.subnets.length) return "No Wi-Fi network detected on this phone. Connect to the same Wi-Fi as your PC (or use USB: npm run android:usb).";
  if (d.corsBlocked) return `A server answered at ${d.corsBlocked}:${port} but the app is not allowed to read it. In apps/api/.env add http://localhost to CORS_ORIGINS and restart the API.`;
  const me = d.phone.length ? ` This phone is ${d.phone.map((p) => p.address).join(", ")}.` : "";
  if (d.hits.length) return `Something answered at ${d.hits.join(", ")} on port ${port}, but it is not the FinTrack API. If your PC should be at that address, another device may be using the same IP address (an address conflict) - run "npm run android:netcheck" on the PC.${me}`;
  return `${me.trim()} No FinTrack server found on ${d.subnets.map((s) => s + ".x").join(", ")} (port ${port}). Check: the API is running with --host 0.0.0.0, the Windows firewall allows port ${port}, the Wi-Fi network is set to Private, and PC and phone share the same Wi-Fi (guest networks block this). If the PC's address is the same as the phone's, or another device uses it, that is an address conflict.`.trim();
}
