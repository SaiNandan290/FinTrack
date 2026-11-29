// Builds a SIGNED RELEASE app (APK) that talks to your deployed https API. Use this build on your phone for real use:
// unlike debug builds it is not debuggable (no USB inspection of the app's storage/WebView), allows no plain http,
// and the notification reader never looks at apps outside the allow-list.
//
// One-time: create a signing key (keep the file and passwords safe - you need the same key for every update):
//   keytool -genkeypair -v -keystore fintrack-release.jks -alias fintrack -keyalg RSA -keysize 4096 -validity 10000
// Then (PowerShell: $env:NAME="value"; bash: export NAME=value):
//   FINTRACK_KEYSTORE=path/to/fintrack-release.jks  FINTRACK_KEYSTORE_PASS=...  FINTRACK_KEY_ALIAS=fintrack  FINTRACK_KEY_PASS=...
//   npm run android:release -- --api https://your-api.example.com
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const args = process.argv.slice(2);
const i = args.indexOf("--api");
const apiUrl = i >= 0 ? args[i + 1] : process.env.VITE_API_URL;
if (!apiUrl || !apiUrl.startsWith("https://")) {
  console.error("\nA release build needs your deployed https API address:\n  npm run android:release -- --api https://your-api.example.com\n");
  process.exit(1);
}
const need = ["FINTRACK_KEYSTORE", "FINTRACK_KEYSTORE_PASS", "FINTRACK_KEY_ALIAS", "FINTRACK_KEY_PASS"].filter((k) => !process.env[k]);
if (need.length) {
  console.error(`\nMissing ${need.join(", ")}. Create a key once with:\n  keytool -genkeypair -v -keystore fintrack-release.jks -alias fintrack -keyalg RSA -keysize 4096 -validity 10000\nand set the variables (see the top of scripts/android-release.mjs).\n`);
  process.exit(1);
}
if (!fs.existsSync(process.env.FINTRACK_KEYSTORE)) { console.error(`Keystore not found: ${process.env.FINTRACK_KEYSTORE}`); process.exit(1); }
const run = (cmd, env = process.env) => { console.log(`\n> ${cmd.replace(/--keystore(alias)?pass \S+/g, "--keystore$1pass ***")}`); execSync(cmd, { stdio: "inherit", env }); };
const extra = args.filter((a, k) => !(a === "--api" || k === i + 1));
run(`node scripts/setup-android.mjs --api ${apiUrl} ${extra.join(" ")}`);
const q = (v) => JSON.stringify(v);
run(`npx cap build android --androidreleasetype APK --keystorepath ${q(path.resolve(process.env.FINTRACK_KEYSTORE))} --keystorepass ${q(process.env.FINTRACK_KEYSTORE_PASS)} --keystorealias ${q(process.env.FINTRACK_KEY_ALIAS)} --keystorealiaspass ${q(process.env.FINTRACK_KEY_PASS)}`);
console.log("\nDone. The signed APK is in android/app/build/outputs/apk/release/. Install it with:\n  adb install -r android/app/build/outputs/apk/release/app-release-signed.apk\n(uninstall the debug build first if Android refuses: the signatures differ)");
