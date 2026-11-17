// Cross-platform Android setup (Windows / macOS / Linux). Run from apps/web:
//   npm run android:setup -- --api https://your-api.example.com      (production-style: https API)
//   npm run android:dev                                               (emulator + local API over http, development only)
//   npm run android:dev -- --api http://192.168.1.20:8000             (real phone on the same Wi-Fi as your PC)
// Android SDK on another drive (e.g. E:):  add  --sdk "E:\Android\Sdk"   (or set the ANDROID_HOME environment variable)
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const args = process.argv.slice(2);
const dev = args.includes("--dev");
const clean = args.includes("--clean"); // delete android/ (stale caches / old paths) and regenerate it
const apiIdx = args.indexOf("--api");
const api = apiIdx >= 0 ? args[apiIdx + 1] : process.env.VITE_API_URL || (dev ? "http://10.0.2.2:8000" : "");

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

console.log(`API address baked into this build: ${api}${dev ? "  (DEV MODE: cleartext http allowed)" : ""}`);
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
xml = xml.replace(/\s+android:usesCleartextTraffic="(true|false)"/, "");
if (dev) xml = xml.replace("<application", '<application android:usesCleartextTraffic="true"');
fs.writeFileSync(mf, xml);
console.log(dev ? "Manifest: cleartext http ENABLED (dev only - do not ship this build)" : "Manifest: cleartext http disabled");

run("npx cap sync android");
console.log("\nDone. Next: npx cap open android   (then press Run in Android Studio)");
