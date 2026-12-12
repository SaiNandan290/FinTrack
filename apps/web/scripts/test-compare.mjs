// Tests for the on-device share parser (src/lib/compare.ts), bundled to .tmp/compare.mjs by `npm run test:compare`.
import { parseShared, targetUrl, targetsFor, TARGETS, targetById, cleanQuery } from "../.tmp/compare.mjs";
let fail = 0;
const eq = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { fail++; console.log(`FAIL ${name}\n  got  ${g}\n  want ${w}`); } };
const ok = (name, cond) => { if (!cond) { fail++; console.log(`FAIL ${name}`); } };
const p = (s) => { const r = parseShared(s); return [r.query, r.source, r.kind, r.price]; };

eq("blinkit", p("Check out Amul Taaza Toned Fresh Milk on blinkit https://blinkit.com/prn/amul-taaza/prid/123"), ["Amul Taaza Toned Fresh Milk", "blinkit", "grocery", null]);
eq("zepto", p("Hey! Check out Amul Gold Full Cream Milk (500 ml) on Zepto. Get it delivered in 10 minutes! https://www.zeptonow.com/pn/amul-gold/pvid/abc"), ["Amul Gold Full Cream Milk (500 ml)", "zepto", "grocery", null]);
eq("instamart", p("Amul Butter 100 g - Swiggy Instamart https://www.swiggy.com/instamart/item/ABC12"), ["Amul Butter 100 g", "instamart", "grocery", null]);
eq("swiggy restaurant", p("Check out Meghana Foods on Swiggy: https://www.swiggy.com/restaurants/meghana-foods-residency-road-bangalore-12345"), ["Meghana Foods", "swiggy", "food", null]);
eq("zomato short link", p("https://zoma.to/r/123456"), ["", "zomato", "food", null]);
eq("link only", p("https://blinkit.com/prn/amul-gold-milk/prid/14639"), ["amul gold milk", "blinkit", "grocery", null]);
eq("price", p("Tata Salt 1 kg at ₹28 on BigBasket https://www.bigbasket.com/pd/241600/tata-salt-1-kg/"), ["Tata Salt 1 kg", "bigbasket", "grocery", 28]);
eq("food guess", p("Biryani from Paradise"), ["Biryani Paradise", null, "food", null]);
eq("plain typed", p("toor dal 1kg"), ["toor dal 1kg", null, "grocery", null]);

// hostile / odd input
const evil = parseShared("javascript:alert(1) <script>x</script> ‮evil\u0000 https://evil.example/zepto");
ok("no markup in query: " + evil.query, !/[<>]/.test(evil.query) && !/[\u0000‮]/.test(evil.query));
eq("unknown host is not a source", evil.source, null);
ok("long input capped", parseShared("milk ".repeat(2000)).query.length <= 80);
eq("cleanQuery", cleanQuery("  a​b <c> \"d\"  "), "a b c d");

// links: always https, only the app's own hosts, query encoded
for (const t of TARGETS) {
  const u = new URL(targetUrl(t, 'milk & eggs#1?x=<y>'));
  ok(`${t.id} https`, u.protocol === "https:");
  ok(`${t.id} host ${u.hostname}`, t.hosts.includes(u.hostname));
  ok(`${t.id} no raw query chars`, !u.href.includes("<") && !u.href.includes(" & "));
}
eq("blinkit search", targetUrl(targetById("blinkit"), "amul milk"), "https://blinkit.com/s/?q=amul%20milk");
eq("empty query opens home", targetUrl(targetById("zepto"), "  "), "https://www.zeptonow.com/");
eq("zomato home", targetUrl(targetById("zomato"), "meghana"), "https://www.zomato.com/");
eq("targets exclude source", targetsFor("grocery", "blinkit").map((t) => t.id), ["zepto", "instamart", "bigbasket", "jiomart"]);
eq("food targets", targetsFor("food", "swiggy").map((t) => t.id), ["zomato", "magicpin"]);
eq("instamart label", targetById("instamart").name, "Swiggy Instamart");
eq("swiggy app needs paste", [targetById("instamart").pasteInApp, targetById("swiggy").pasteInApp, !!targetById("blinkit").pasteInApp], [true, true, false]);

// the phone's allow-list (CompareApps.java) must match this list exactly: same apps, packages and hosts
import { readFileSync } from "node:fs";
const java = readFileSync(new URL("../android-plugin/CompareApps.java", import.meta.url), "utf8");
const javaApps = Object.fromEntries([...java.matchAll(/openable\("([^"]+)", "([^"]+)"((?:, "[^"]+")+)\)/g)]
  .map((m) => [m[1], { pkg: m[2], hosts: [...m[3].matchAll(/"([^"]+)"/g)].map((h) => h[1]) }]));
eq("java app ids", Object.keys(javaApps).sort(), TARGETS.map((t) => t.id).sort());
for (const t of TARGETS) eq(`java ${t.id}`, javaApps[t.id], { pkg: t.pkg, hosts: t.hosts });
const manifestPkgs = [...readFileSync(new URL("./setup-android.mjs", import.meta.url), "utf8").match(/const pkgs = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
eq("manifest packages", manifestPkgs, [...new Set(TARGETS.map((t) => t.pkg))].sort());

console.log(fail ? `${fail} COMPARE TEST(S) FAILED` : "ALL COMPARE TESTS PASSED");
process.exit(fail ? 1 : 0);
