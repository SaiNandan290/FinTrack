// Cross-platform Android setup (Windows / macOS / Linux). Run from apps/web:
//   npm run android:setup -- --api https://your-api.example.com      (production-style: https API)
//   npm run android:dev                                               (emulator + local API over http, development only)
//   npm run android:dev -- --usb                                      (phone on USB cable: no Wi-Fi/firewall needed; then run npm run android:usb)
//   npm run android:dev -- --lan                                      (real phone on the same Wi-Fi: uses this PC's Wi-Fi IP automatically)
//   npm run android:dev -- --api http://192.168.1.20:8000             (same, but you type the address)
// Android SDK on another drive (e.g. E:):  add  --sdk "E:\Android\Sdk"   (or set the ANDROID_HOME environment variable)
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lanCandidates } from "./net.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const args = process.argv.slice(2);
const dev = args.includes("--dev");
const clean = args.includes("--clean"); // delete android/ (stale caches / old paths) and regenerate it
const apiIdx = args.indexOf("--api");
const wantLan = args.includes("--lan");
const usb = args.includes("--usb"); // phone connected by USB: reaches the PC's API through `adb reverse`
let lan = null;
if (wantLan) {
  const cands = lanCandidates();
  console.log("Network adapters found (best first):");
  cands.forEach((c, i) => console.log(`  ${i === 0 ? ">" : " "} ${c.address}  "${c.name}"${c.virtual ? "  (virtual)" : ""}`));
  const best = cands.find((c) => !c.virtual);
  if (!best) { console.error("\nNo real Wi-Fi/Ethernet adapter found. Use USB instead: npm run android:dev -- --usb\n"); process.exit(1); }
  lan = best.address;
  console.log(`Using ${lan}. Wrong one? Pass the right address yourself: --api http://<address>:8000  (or use --usb)`);
}
const TARGET_FILE = ".android-target.json"; // remembers the last address you built with (git-ignored)
const saved = (() => { try { return JSON.parse(fs.readFileSync(TARGET_FILE, "utf8")).api || ""; } catch { return ""; } })();
let api = usb ? "http://localhost:8000" : lan ? `http://${lan}:8000` : apiIdx >= 0 ? args[apiIdx + 1] : process.env.VITE_API_URL || "";
let how = api ? "from the options you gave" : "";
if (!api && dev) {
  if (saved) { api = saved; how = "REUSED from your last build (.android-target.json)"; }
  else { api = "http://10.0.2.2:8000"; how = "DEFAULT - works on the EMULATOR ONLY. For a real phone use --lan or --usb"; }
}
if (!api) {
  console.error("\nMissing API address. Example:\n  npm run android:setup -- --api https://your-api.example.com\n");
  process.exit(1);
}
if (!dev && !api.startsWith("https://")) {
  console.error("\nProduction-style builds need an https:// API address (Android blocks plain http).\nFor local testing use: npm run android:dev\n");
  process.exit(1);
}

const env = { ...process.env, VITE_API_URL: api, CAP_DEV: dev ? "1" : "" };
const run = (cmd) => { console.log(`\n> ${cmd}`); execSync(cmd, { stdio: "inherit", env }); };

console.log(`API address baked into this build: ${api}  [${how}]${dev ? "  (DEV MODE: cleartext http allowed)" : ""}`);
if (dev && how.startsWith("from")) fs.writeFileSync(TARGET_FILE, JSON.stringify({ api }) + "\n");
run("npm run build");
if (clean && fs.existsSync("android")) {
  console.log("Removing old android/ folder (close Android Studio first if this fails)...");
  fs.rmSync("android", { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
if (!fs.existsSync("android")) run("npx cap add android");

// 1) copy the native UPI plugin into the generated project
const pkgDir = path.join("android", "app", "src", "main", "java", "app", "fintrack", "mobile");
fs.mkdirSync(pkgDir, { recursive: true });
for (const f of fs.readdirSync("android-plugin")) {
  if (f.endsWith(".java")) fs.copyFileSync(path.join("android-plugin", f), path.join(pkgDir, f));
}
console.log(`Copied plugin sources to ${pkgDir}`);

// 2) tell Gradle where the Android SDK lives (needed when it is not in the default C: location)
const sdkIdx = args.indexOf("--sdk");
const sdk = sdkIdx >= 0 ? args[sdkIdx + 1] : process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (sdk) {
  if (fs.existsSync(sdk)) {
    fs.writeFileSync(path.join("android", "local.properties"), `sdk.dir=${sdk.replace(/\\/g, "/")}\n`);
    console.log(`Gradle SDK location set to ${sdk}`);
  } else {
    console.warn(`WARNING: SDK folder not found: ${sdk} - Android Studio will ask for it when you open the project`);
  }
} else {
  console.log("No --sdk / ANDROID_HOME given: Android Studio will fill in the SDK location when you open the project.");
}

// 3) patch AndroidManifest.xml (idempotent)
const mf = path.join("android", "app", "src", "main", "AndroidManifest.xml");
let xml = fs.readFileSync(mf, "utf8");
if (!xml.includes("UpiListenerService")) {
  const service = `
        <service android:name=".UpiListenerService" android:label="FinTrack payment capture" android:exported="true"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter><action android:name="android.service.notification.NotificationListenerService" /></intent-filter>
        </service>
    `;
  xml = xml.replace("</application>", service + "</application>");
  console.log("Manifest: added notification-listener service");
}
if (!xml.includes("RECEIVE_SMS")) {
  xml = xml.replace("<application", '<uses-permission android:name="android.permission.RECEIVE_SMS" />\n    <application');
  console.log("Manifest: added RECEIVE_SMS (receive-only; READ_SMS is NOT requested)");
}
if (!xml.includes("SmsReceiver")) {
  const receiver = `
        <receiver android:name=".SmsReceiver" android:exported="true" android:permission="android.permission.BROADCAST_SMS">
            <intent-filter android:priority="999"><action android:name="android.provider.Telephony.SMS_RECEIVED" /></intent-filter>
        </receiver>
    `;
  xml = xml.replace("</application>", receiver + "</application>");
  console.log("Manifest: added bank-SMS receiver");
}
// Share -> FinTrack ("Compare before you buy"): FinTrack appears in the Share menu for plain text only (product and
// restaurant names/links). No deep links into FinTrack are added, so other apps can't open FinTrack screens directly.
if (!xml.includes("android.intent.action.SEND")) {
  const at = xml.indexOf(".MainActivity");
  const end = at < 0 ? -1 : xml.indexOf("</intent-filter>", at);
  if (end < 0) throw new Error("Could not find MainActivity's intent-filter in AndroidManifest.xml");
  const share = `
            <intent-filter android:label="Compare in FinTrack">
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>`;
  xml = xml.slice(0, end + "</intent-filter>".length) + share + xml.slice(end + "</intent-filter>".length);
  console.log("Manifest: added Share -> FinTrack (text only)");
}
// Optional second Share entry for apps that share a picture with the product name/link attached (e.g. Blinkit). It is
// DISABLED here; the user can switch it on in FinTrack (Compare page). Only the attached text is read, never the picture.
if (!xml.includes("SharePictureAlias")) {
  const at = xml.indexOf(".MainActivity");
  const end = at < 0 ? -1 : xml.indexOf("</activity>", at);
  if (end < 0) throw new Error("Could not find MainActivity in AndroidManifest.xml");
  const alias = `
        <activity-alias
            android:name=".SharePictureAlias"
            android:targetActivity=".MainActivity"
            android:enabled="false"
            android:exported="true"
            android:label="Compare in FinTrack">
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="image/*" />
            </intent-filter>
        </activity-alias>`;
  xml = xml.slice(0, end + "</activity>".length) + alias + xml.slice(end + "</activity>".length);
  console.log("Manifest: added optional picture Share entry (off until the user turns it on)");
}
// Android 11+ only lets an app see other apps it names: just the shopping / food apps the Compare buttons can open
// (no QUERY_ALL_PACKAGES).
if (!xml.includes("<queries>")) {
  const pkgs = ["com.grofers.customerapp", "com.zeptoconsumerapp", "in.swiggy.android", "com.bigbasket.mobileapp",
    "com.jpl.jiomart", "com.application.zomato", "com.magicpin.local"];
  xml = xml.replace("<application", `<queries>\n${pkgs.map((p) => `        <package android:name="${p}" />`).join("\n")}\n    </queries>\n    <application`);
  console.log("Manifest: added package visibility for the Compare apps");
}
// 4) no backups of app data: the payment queue, the dedupe key and the login session must not end up in Google Drive
//    backups or be copied to another phone. (Android 12+ also needs the data-extraction rules for device-to-device transfer.)
xml = xml.replace(/\s+android:allowBackup="(true|false)"/, "").replace(/\s+android:fullBackupContent="[^"]*"/, "").replace(/\s+android:dataExtractionRules="[^"]*"/, "");
xml = xml.replace("<application", '<application android:allowBackup="false" android:fullBackupContent="false" android:dataExtractionRules="@xml/data_extraction_rules"');
const xmlDir = path.join("android", "app", "src", "main", "res", "xml");
fs.mkdirSync(xmlDir, { recursive: true });
const ex = ["root", "file", "database", "sharedpref", "external"].map((d) => `    <exclude domain="${d}" path="." />`).join("\n");
fs.writeFileSync(path.join(xmlDir, "data_extraction_rules.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n  <cloud-backup>\n${ex}\n  </cloud-backup>\n  <device-transfer>\n${ex}\n  </device-transfer>\n</data-extraction-rules>\n`);
console.log("Manifest: app-data backup disabled (allowBackup=false + data-extraction rules)");

xml = xml.replace(/\s+android:usesCleartextTraffic="(true|false)"/, "");
if (dev) xml = xml.replace("<application", '<application android:usesCleartextTraffic="true"');
fs.writeFileSync(mf, xml);
console.log(dev ? "Manifest: cleartext http ENABLED (dev only - do not ship this build)" : "Manifest: cleartext http disabled");

run("npx cap sync android");
console.log("\nDone. Next: npx cap open android   (then press Run in Android Studio)");
if (usb) console.log("USB mode: after the app is installed run `npm run android:usb` (and again after every reconnect) so the phone can reach this PC.");
