// End-to-end check of server-identity pinning against real API processes (run by scripts/test-identity.sh).
// REAL = your FinTrack API, OTHER = a different FinTrack server (different SECRET_KEY), FAKE = a device that answers
// /health like FinTrack and records any Authorization header it receives.
const [REAL, OTHER, FAKE] = process.argv.slice(2);
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { protocol: "http:" };
const api = await import("../.tmp/api.mjs");
let fails = 0;
const check = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } else console.log("ok  ", name); };

api.setApiUrl(REAL);
const reg = await fetch(`${REAL}/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `id${Date.now()}@x.io`, password: "identity-pass-1" }) }).then((r) => r.json());
check("pins the server after login", await api.pinServer(REAL) && !!api.pinnedKey());
api.setTokens(reg.access_token, reg.refresh_token);
check("same server verifies", (await api.verifyServer(REAL)) === "match");
check("a different FinTrack server is rejected", (await api.verifyServer(OTHER)) === "mismatch");
check("a fake that only imitates /health cannot prove identity", ["mismatch", "unverifiable"].includes(await api.verifyServer(FAKE)));
check("dead address is unreachable", (await api.verifyServer("http://127.0.0.1:9")) === "unreachable");

// automatic recovery: saved address dead, the impostors come first in the remembered list, the real server last
localStorage.setItem("ft_api_history", JSON.stringify([FAKE, OTHER, REAL]));
api.setApiUrl("http://127.0.0.1:9");
const me = await api.api.get("/auth/me").catch((e) => ({ error: String(e) }));
check("recovery switches only to the verified server", api.getApiUrl() === REAL && me.email?.startsWith("id"));
const seen = await fetch(`${FAKE}/__seen`).then((r) => r.json());
check("the impostor never received the session token", seen.auth === 0);
console.log(fails ? `${fails} FAILED` : "ALL IDENTITY TESTS PASSED");
process.exit(fails ? 1 : 0);
