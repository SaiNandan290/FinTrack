globalThis.location = { protocol: "http:" };
let mode = "ok", scans = 0;
globalThis.fetch = async (url, init = {}) => {
  const ip = url.match(/http:\/\/([\d.]+):/)[1];
  const target = "192.168.1.20";
  if (ip !== target) { if (init.mode === "no-cors") scans++; await new Promise((r) => setTimeout(r, 2)); throw new TypeError("net"); }
  if (mode === "none") throw new TypeError("net");
  if (init.mode === "no-cors") return { type: "opaque", ok: false, status: 0 };
  if (mode === "cors") throw new TypeError("CORS");
  if (mode === "other") return { ok: true, json: async () => ({ hello: "world" }) };
  return { ok: true, json: async () => ({ status: "ok", app: "fintrack" }) };
};
const { discoverServer, describeDiscovery, isPrivateLanUrl, portOf } = await import("../.tmp/discover.mjs");
const phone = async () => [{ name: "wlan0", address: "192.168.1.55" }, { name: "rmnet_data0", address: "10.55.3.9" }, { name: "lo", address: "127.0.0.1" }];
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } else console.log("ok  ", name); };

let t = Date.now(); let d = await discoverServer(8000, phone);
check("finds FinTrack at the PC's current IP", d.url === "http://192.168.1.20:8000");
check("scans only the Wi-Fi /24 (cellular rmnet & loopback excluded)", d.subnets.length === 1 && d.subnets[0] === "192.168.1" && d.phone.length === 1);
check("own address skipped: 253 hosts probed (252 silent + the PC)", scans === 252);
console.log("     scan took", Date.now() - t, "ms (mocked network)");
mode = "cors"; d = await discoverServer(8000, phone);
check("CORS-blocked server is reported with the fix", d.url === null && d.corsBlocked === "192.168.1.20" && describeDiscovery(d, 8000).includes("CORS_ORIGINS"));
mode = "other"; d = await discoverServer(8000, phone);
check("a different service on :8000 is not mistaken for FinTrack", d.url === null && describeDiscovery(d, 8000).includes("not the FinTrack API"));
mode = "none"; d = await discoverServer(8000, phone);
check("nothing found -> actionable message", d.url === null && /firewall/.test(describeDiscovery(d, 8000)) && /192\.168\.1\.x/.test(describeDiscovery(d, 8000)));
d = await discoverServer(8000, async () => []);
check("no Wi-Fi -> says so", /No Wi-Fi/.test(describeDiscovery(d, 8000)));
globalThis.location = { protocol: "https:" }; d = await discoverServer(8000, phone);
check("https page cannot scan http hosts", d.httpsBlocked && /android:dev/.test(describeDiscovery(d, 8000)));
check("helpers", isPrivateLanUrl("http://192.168.0.4:8000") && !isPrivateLanUrl("https://api.example.com") && !isPrivateLanUrl("http://localhost:8000") && portOf("http://10.0.0.2:9000") === 9000);
console.log(fails ? `${fails} FAILED` : "ALL DISCOVERY TESTS PASSED");
