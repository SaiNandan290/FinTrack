// "Compare before you buy": runs entirely on the device (phone app or browser).
// What the user shares or types is cleaned here and turned into search links for the other apps. It is never sent to
// the FinTrack server and never stored; links in the shared text (which can carry tracking or session codes) are dropped.

export type Kind = "grocery" | "food";

export interface Target {
  id: string;
  name: string;
  kind: Kind;
  /** Android package: lets the phone open the app itself instead of the browser. */
  pkg: string;
  /** Web search address; when absent the app opens on its home page and the name is on the clipboard. */
  search?: (q: string) => string;
  home: string;
  /** Hosts this app's links may use (checked again in the native code before anything is opened). */
  hosts: string[];
  /** The phone app opens on the right page but ignores the search words in the link, so the user pastes the name. */
  pasteInApp?: boolean;
}

const enc = encodeURIComponent;

// Search addresses: Blinkit's is confirmed; the others follow each site's current web search and fall back to
// "name copied - paste it" if a site changes. Zomato and magicpin search needs a city, so they open on their home page.
export const TARGETS: Target[] = [
  { id: "blinkit", name: "Blinkit", kind: "grocery", pkg: "com.grofers.customerapp", hosts: ["blinkit.com"],
    search: (q) => `https://blinkit.com/s/?q=${enc(q)}`, home: "https://blinkit.com/" },
  { id: "zepto", name: "Zepto", kind: "grocery", pkg: "com.zeptoconsumerapp", hosts: ["www.zeptonow.com", "zeptonow.com"],
    search: (q) => `https://www.zeptonow.com/search?query=${enc(q)}`, home: "https://www.zeptonow.com/" },
  // Instamart lives inside the Swiggy app (it also has a separate app); the Swiggy app opens on Instamart but doesn't
  // fill in the search from a link, so the name is pasted there. In a browser the link does search.
  { id: "instamart", name: "Swiggy Instamart", kind: "grocery", pkg: "in.swiggy.android", hosts: ["www.swiggy.com", "swiggy.com"],
    search: (q) => `https://www.swiggy.com/instamart/search?query=${enc(q)}`, home: "https://www.swiggy.com/instamart", pasteInApp: true },
  { id: "bigbasket", name: "BigBasket", kind: "grocery", pkg: "com.bigbasket.mobileapp", hosts: ["www.bigbasket.com", "bigbasket.com"],
    search: (q) => `https://www.bigbasket.com/ps/?q=${enc(q)}`, home: "https://www.bigbasket.com/" },
  { id: "jiomart", name: "JioMart", kind: "grocery", pkg: "com.jpl.jiomart", hosts: ["www.jiomart.com", "jiomart.com"],
    search: (q) => `https://www.jiomart.com/search/${enc(q)}`, home: "https://www.jiomart.com/" },
  { id: "swiggy", name: "Swiggy", kind: "food", pkg: "in.swiggy.android", hosts: ["www.swiggy.com", "swiggy.com"],
    search: (q) => `https://www.swiggy.com/search?query=${enc(q)}`, home: "https://www.swiggy.com/", pasteInApp: true },
  { id: "zomato", name: "Zomato", kind: "food", pkg: "com.application.zomato", hosts: ["www.zomato.com", "zomato.com"],
    home: "https://www.zomato.com/" },
  { id: "magicpin", name: "magicpin", kind: "food", pkg: "com.magicpin.local", hosts: ["magicpin.in", "www.magicpin.in"],
    home: "https://magicpin.in/" },
];

export const targetById = (id: string) => TARGETS.find((t) => t.id === id);

/** The address a button opens: the app's search for the item, or its home page. */
export function targetUrl(t: Target, query: string): string {
  const q = cleanQuery(query);
  return t.search && q ? t.search(q) : t.home;
}

/** Other apps of the same kind (the app the item came from is left out). */
export function targetsFor(kind: Kind, source?: string | null): Target[] {
  return TARGETS.filter((t) => t.kind === kind && t.id !== source);
}

export interface Shared {
  query: string;          // what to search for (editable by the user)
  kind: Kind;
  source: string | null;  // app id the item was shared from, if recognised
  price: number | null;   // a price in the shared message, if any
}

const MAX_IN = 1000;
const MAX_QUERY = 80;
const URL_RX = /\bhttps?:\/\/[^\s<>"']{1,500}/gi;
const SOURCE_HOSTS: [RegExp, string][] = [
  [/(^|\.)blinkit\.com$/, "blinkit"],
  [/(^|\.)(zeptonow\.com|zepto\.co|zepto\.com)$/, "zepto"],
  [/(^|\.)(bigbasket\.com|bigbasket\.page\.link|bbnow\.in)$/, "bigbasket"],
  [/(^|\.)jiomart\.com$/, "jiomart"],
  [/(^|\.)(zomato\.com|zoma\.to)$/, "zomato"],
  [/(^|\.)magicpin\.in$/, "magicpin"],
  [/(^|\.)(swiggy\.com|swiggy\.in|swig\.gy|swiggy\.onelink\.me)$/, "swiggy"],
];
const APP_WORDS = /\b(?:swiggy\s+instamart|instamart|blinkit|zepto(?:now)?|swiggy|zomato|big\s?basket|jio\s?mart|magicpin)\b/gi;
const FILLER = new RegExp(
  "\\b(?:hey|hi|wow|check(?:\\s+it)?\\s+out|checkout|look\\s+at|i\\s+found|found|have\\s+a\\s+look\\s+at|shop(?:ping)?|buy|order(?:ing)?(?:\\s+now)?|"
  + "get\\s+it(?:\\s+delivered)?|delivered\\s+in\\s+\\d+\\s*(?:min(?:ute)?s?|mins)|in\\s+\\d+\\s*(?:min(?:ute)?s?|mins)|download\\s+the\\s+app|"
  + "shared\\s+(?:from|via)|via|on|from|at|for|only|just|now|this|these|here|available|link|app)\\b",
  "gi");
const FOOD_WORDS = /\b(?:restaurant|restaurants|biryani|pizza|burger|thali|meals?|combo|dosa|idli|cafe|kitchen|foods|dhaba|rolls?|shawarma|momos?|bakery|sweets)\b/i;

function stripUnsafe(s: string): string {
  // control characters and invisible direction / zero-width characters
  return s.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯﻿]/g, " ");
}

/** A search query that is safe to put in a link: plain text, bounded length. */
export function cleanQuery(s: string): string {
  return stripUnsafe(s || "").replace(/[<>{}\[\]|\\^`"]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY).trim();
}

function sourceOf(urls: URL[], text: string): string | null {
  for (const u of urls) {
    const host = u.hostname.toLowerCase();
    for (const [rx, id] of SOURCE_HOSTS) {
      if (rx.test(host)) return id === "swiggy" && (/\/instamart\b/i.test(u.pathname) || /instamart/i.test(text)) ? "instamart" : id;
    }
  }
  // app names are only taken from the message words, never from inside a link
  const m = text.replace(URL_RX, " ").match(/\b(swiggy\s+instamart|instamart|blinkit|zepto|swiggy|zomato|big\s?basket|jio\s?mart|magicpin)\b/i);
  if (!m) return null;
  const w = m[1].toLowerCase().replace(/\s+/g, "");
  return w.includes("instamart") ? "instamart" : w === "jiomart" ? "jiomart" : w;
}

/** Name from a link path when the message has no text: /prn/amul-gold-milk/prid/1 -> "amul gold milk". */
function nameFromPath(urls: URL[]): string {
  for (const u of urls) {
    const parts = u.pathname.split("/").filter(Boolean);
    const i = parts.findIndex((p) => ["prn", "pn", "restaurants", "restaurant", "pd", "p", "product", "item"].includes(p.toLowerCase()));
    const slug = i >= 0 ? parts[i + 1] : undefined;
    if (slug && /[a-z]/i.test(slug)) {
      const words = decodeURIComponent(slug).replace(/[-_+]+/g, " ").replace(/\b(?:[a-z]*\d[a-z\d]*)\b/gi, " ").trim();
      if (words.length >= 3) return words;
    }
  }
  return "";
}

/** Clean up text shared from a shopping / food app (or pasted on the website). Pure and on-device. */
export function parseShared(raw: string): Shared {
  const text = stripUnsafe(String(raw || "").slice(0, MAX_IN));
  const urls: URL[] = [];
  for (const m of text.match(URL_RX) || []) {
    try { const u = new URL(m); if (u.protocol === "https:" || u.protocol === "http:") urls.push(u); } catch { /* not a link */ }
  }
  const source = sourceOf(urls, text);
  const pm = text.match(/(?:₹|\brs\.?|\binr)\s*([\d,]{1,9}(?:\.\d{1,2})?)/i);
  const price = pm ? Number(pm[1].replace(/,/g, "")) || null : null;

  let q = text.replace(URL_RX, " ")
    .replace(/(?:₹|\brs\.?|\binr)\s*[\d,]+(?:\.\d{1,2})?/gi, " ")
    .replace(APP_WORDS, " ")
    .replace(FILLER, " ")
    .replace(/[!?:;|•*"“”‘’]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–,.&']+|[\s\-–,.&']+$/g, "");
  if (q.length < 2) q = nameFromPath(urls);
  q = cleanQuery(q);

  const fromSource = source ? TARGETS.find((t) => t.id === source)?.kind : undefined;
  const kind: Kind = fromSource ?? (FOOD_WORDS.test(text) ? "food" : "grocery");
  return { query: q, kind, source, price };
}
