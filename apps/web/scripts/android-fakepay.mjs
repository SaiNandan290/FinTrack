// Posts a fake "payment successful" notification to the running emulator/phone (debug builds only), via adb.
//   npm run android:fakepay                       -> Rs 349 to Swiggy
//   npm run android:fakepay -- 1250.5 BigBasket   -> custom amount and merchant
//   npm run android:fakepay -- 80 Uber --dry-run  -> only print the adb command
//   npm run android:fakepay -- 500 Rahul --received -> "You received Rs 500 from Rahul" (money in, logged as income)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const dry = process.argv.includes("--dry-run");
const received = process.argv.includes("--received");
const amount = Number(args[0] ?? 349);
const merchant = (args.slice(1).join(" ") || "Swiggy").replace(/[^A-Za-z0-9 &.\-]/g, "").slice(0, 40);
if (!(amount > 0)) { console.error("Amount must be a positive number, e.g. npm run android:fakepay -- 349 Swiggy"); process.exit(1); }

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const exe = process.platform === "win32" ? "adb.exe" : "adb";
const adb = sdk && fs.existsSync(path.join(sdk, "platform-tools", exe)) ? path.join(sdk, "platform-tools", exe) : "adb";
const q = (s) => `'${s.replace(/'/g, "'\\''")}'`; // quote for the device's shell
const text = received ? `You received Rs ${amount} from ${merchant}` : `You paid Rs ${amount} to ${merchant}`;
const remote = ["cmd", "notification", "post", "-S", "bigtext", "-t", q(received ? "Money received" : "Payment successful"), `fakepay${Date.now()}`, q(text)].join(" ");

console.log(`${adb} shell ${remote}`);
if (dry) process.exit(0);
try {
  execFileSync(adb, ["shell", remote], { stdio: "inherit" });
  console.log(`\nPosted: "${text}"\nIn the app open Settings -> UPI auto-capture and press "Upload now" (or wait about a minute).`);
} catch {
  console.error("\nadb failed. Is the emulator running (adb devices)? Set ANDROID_HOME so the script can find platform-tools.");
  process.exit(1);
}
