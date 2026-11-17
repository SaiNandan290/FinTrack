// Finds stale / wrong paths after moving Android Studio, the SDK, .android or AVD folders to another drive.
//   npm run android:doctor
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
let problems = 0;
const ok = (m) => console.log(`  OK    ${m}`);
const bad = (m) => { problems++; console.log(`  FIX   ${m}`); };
const info = (m) => console.log(`  info  ${m}`);
const section = (t) => console.log(`\n== ${t}`);
const drive = (p) => (/^[A-Za-z]:/.test(p || "") ? p[0].toUpperCase() : "");
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

// ---- 1. environment variables
section("Environment variables (should point to your new drive)");
const vars = ["ANDROID_HOME", "ANDROID_SDK_ROOT", "ANDROID_USER_HOME", "ANDROID_AVD_HOME", "GRADLE_USER_HOME", "JAVA_HOME"];
for (const v of vars) {
  const val = process.env[v];
  if (!val) { info(`${v} is not set${v === "ANDROID_USER_HOME" ? "  (without it, Android tools re-create .android on C:)" : ""}`); continue; }
  if (!exists(val)) bad(`${v}=${val}  -> folder does not exist`);
  else ok(`${v}=${val}`);
}
if (process.env.ANDROID_HOME && process.env.ANDROID_SDK_ROOT && process.env.ANDROID_HOME !== process.env.ANDROID_SDK_ROOT)
  bad("ANDROID_HOME and ANDROID_SDK_ROOT differ - set both to the same SDK folder, or delete ANDROID_SDK_ROOT");

// ---- 2. generated Android project
section("Android project (apps/web/android)");
const wantSdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!exists("android")) {
  info("android/ does not exist yet - run: npm run android:dev -- --sdk \"E:\\Android\\Sdk\"");
} else {
  const lp = path.join("android", "local.properties");
  if (!exists(lp)) info("no local.properties (Android Studio will create one when you open the project)");
  else {
    const m = fs.readFileSync(lp, "utf8").match(/^sdk\.dir=(.*)$/m);
    const sdk = m ? m[1].trim().replace(/\\:/g, ":").replace(/\\\\/g, "\\") : "";
    if (!sdk) bad("local.properties has no sdk.dir");
    else if (!exists(sdk)) bad(`local.properties sdk.dir=${sdk}  -> folder does not exist (this is the usual cause of "old C: path" errors)`);
    else if (wantSdk && path.resolve(sdk).toLowerCase() !== path.resolve(wantSdk).toLowerCase()) bad(`local.properties sdk.dir=${sdk} differs from ANDROID_HOME=${wantSdk}`);
    else ok(`sdk.dir=${sdk}`);
  }
  // scan generated text files for hard-coded Windows user paths
  const SKIP = new Set(["build", ".gradle", "node_modules", ".git"]);
  const EXT = new Set([".properties", ".gradle", ".kts", ".xml", ".json", ".iml", ".txt", ".cfg", ".ini"]);
  const hits = [];
  const re = /[A-Za-z](?:\\:|:)(?:\\\\|\\|\/)+(?:Users|Program Files|ProgramData)[^\s"'<>]*/gi;
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p); continue; }
      if (!EXT.has(path.extname(e.name)) || fs.statSync(p).size > 2_000_000) continue;
      fs.readFileSync(p, "utf8").split(/\r?\n/).forEach((line, i) => { const mm = line.match(re); if (mm && hits.length < 25) hits.push(`${p}:${i + 1}  ${mm[0]}`); });
    }
  })("android");
  if (hits.length) { bad("generated files contain absolute Windows paths (probably the OLD location):"); hits.forEach((h) => console.log(`        ${h}`)); }
  else ok("no absolute Windows paths found in android/ project files");
  if (exists(path.join("android", ".idea")) || exists(path.join("android", ".gradle")))
    info("android/.idea and android/.gradle hold cached paths - 'npm run android:reset' removes them");
}

// ---- 3. emulator definitions
section("Emulator definitions (AVD)");
const avdHome = process.env.ANDROID_AVD_HOME || (process.env.ANDROID_USER_HOME && path.join(process.env.ANDROID_USER_HOME, "avd")) || path.join(os.homedir(), ".android", "avd");
if (!exists(avdHome)) info(`no AVD folder at ${avdHome}`);
else {
  info(`AVD folder: ${avdHome}`);
  const inis = fs.readdirSync(avdHome).filter((f) => f.endsWith(".ini"));
  if (!inis.length) info("no emulators found");
  for (const f of inis) {
    const text = fs.readFileSync(path.join(avdHome, f), "utf8");
    const target = (text.match(/^path=(.*)$/m) || [])[1]?.trim();
    if (!target) continue;
    if (exists(target)) ok(`${f} -> ${target}`);
    else bad(`${f} points to ${target} (missing). Open ${path.join(avdHome, f)} and change path= to the new location of ${target.split(/[\\/]/).pop()}, or delete this emulator in Device Manager and create it again`);
  }
}

// ---- 4. our own source
section("FinTrack source code");
const src = [];
const re2 = /[A-Za-z]:[\\/]+(?:Users|Program Files|ProgramData)/;
for (const base of ["src", "android-plugin", "../api/app"]) {
  if (!exists(base)) continue;
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "__pycache__") walk(p); continue; }
      if (/\.(tsx?|java|py|css|html)$/.test(e.name) && re2.test(fs.readFileSync(p, "utf8"))) src.push(p);
    }
  })(base);
}
src.length ? bad(`hard-coded drive paths in: ${src.join(", ")}`) : ok("no hard-coded drive paths in the app code");

console.log(problems ? `\n${problems} problem(s) found. Typical fix: close Android Studio, then run  npm run android:reset  and re-open the project.\n` : "\nNo path problems found.\n");
process.exit(problems ? 1 : 0);
