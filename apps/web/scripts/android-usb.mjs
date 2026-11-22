// Forwards the phone's localhost:8000 to this PC's API over the USB cable.   npm run android:usb
import { execFileSync } from "node:child_process";
import { findAdb } from "./net.mjs";

const port = process.argv[2] || "8000";
const adb = findAdb();
try {
  console.log(execFileSync(adb, ["devices"]).toString().trim());
  execFileSync(adb, ["reverse", `tcp:${port}`, `tcp:${port}`], { stdio: "inherit" });
  console.log(`\nDone: on the phone, http://localhost:${port} now reaches this PC.\nIn FinTrack: login screen > Server settings > http://localhost:${port} > Test connection > Save.`);
} catch {
  console.error("\nadb failed. Check: USB debugging is on, you accepted the prompt on the phone, 'adb devices' lists it as 'device' (not 'unauthorized'), and ANDROID_HOME is set.");
  process.exit(1);
}
