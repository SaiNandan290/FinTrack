// Explains why a phone cannot reach the API on this PC.   npm run android:netcheck
import net from "node:net";
import { lanCandidates } from "./net.mjs";

const PORT = Number(process.argv[2] || 8000);
const tryConnect = (host) => new Promise((resolve) => {
  const s = net.connect({ host, port: PORT, timeout: 2000 });
  s.once("connect", () => { s.destroy(); resolve(true); });
  s.once("timeout", () => { s.destroy(); resolve(false); });
  s.once("error", () => resolve(false));
});

console.log(`\nChecking the FinTrack API on port ${PORT}\n`);
const local = await tryConnect("127.0.0.1");
console.log(`  ${local ? "OK  " : "FAIL"}  127.0.0.1:${PORT} (this PC)  ${local ? "" : "<- the API is not running. Start it: uvicorn app.main:app --host 0.0.0.0 --reload"}`);

const cands = lanCandidates();
if (!cands.length) console.log("\n  No network adapters with an IPv4 address were found. Is the PC connected to Wi-Fi?");
let reachableAny = false;
for (const c of cands) {
  const ok = await tryConnect(c.address);
  reachableAny ||= ok && !c.virtual;
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${c.address}:${PORT}  adapter "${c.name}"${c.virtual ? "  (virtual - not your Wi-Fi)" : ""}`);
}

console.log("\nWhat this means:");
if (!local) console.log("  1. Start the API first (see above), then run this again.");
else if (cands.length && !cands.some((c) => !c.virtual)) console.log("  Only virtual adapters were found (WSL/VPN/VirtualBox). Connect to Wi-Fi, or disable the VPN, and run again.");
else if (!reachableAny) console.log("  The API answers on 127.0.0.1 but not on the network address: it was started WITHOUT --host 0.0.0.0.\n  Stop it (Ctrl+C) and run:  uvicorn app.main:app --host 0.0.0.0 --reload");
else {
  const best = cands.find((c) => !c.virtual);
  console.log(`  >>> Type this in the app (login screen > Server settings): http://${best.address}:${PORT}   <<<  (your IP can change after reconnecting to Wi-Fi - run this check again)\n`);
  console.log(`  The API is reachable on this PC's network address. If the phone still times out, the block is outside the API:
   a) Windows Firewall (most common). In PowerShell as Administrator:
        netsh advfirewall firewall add rule name="FinTrack API" dir=in action=allow protocol=TCP localport=${PORT}
      and set your Wi-Fi network profile to Private (Settings > Network & internet > Wi-Fi > your network).
   b) Phone and PC must be on the SAME Wi-Fi. Compare the first three numbers of the phone's IP (Settings > Wi-Fi > network details)
      with ${best.address}. Guest networks, college/office Wi-Fi and some routers ("AP/client isolation") block phone-to-PC traffic.
   c) Wrong adapter: test every non-virtual address above from the phone's browser: http://<address>:${PORT}/health
   d) Skip the network entirely: use USB (below).`);
}
console.log(`
USB alternative (works without Wi-Fi, firewall changes or the right IP):
   1. Plug in the phone with USB debugging on.
   2. npm run android:usb            (runs: adb reverse tcp:${PORT} tcp:${PORT})
   3. On the phone, http://localhost:${PORT}/health should now work in the browser.
   4. In the app: login screen > Server settings > http://localhost:${PORT} > Test connection > Save.
   Repeat step 2 each time you reconnect the cable or restart adb.
`);
