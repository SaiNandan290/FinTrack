// Shared helpers for the Android scripts: pick the right LAN adapter and find adb.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const VIRTUAL = /(vethernet|wsl|virtualbox|vbox|vmware|vmnet|hyper-v|docker|tailscale|zerotier|vpn|loopback|bluetooth|pseudo|npcap|tap-|tun|utun|awdl|llw|br-|veth)/i;
const WIFI = /(wi-?fi|wlan|wireless|wlp|en0)/i;
const ETH = /(ethernet|eth\d|enp|eno|en\d)/i;

/** Pure function (unit-testable): rank interfaces, best first. */
export function rank(list) {
  return list
    .filter((i) => i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254."))
    .map((i) => {
      const virtual = VIRTUAL.test(i.name);
      let score = virtual ? -100 : 0;
      if (WIFI.test(i.name)) score += 30; else if (ETH.test(i.name)) score += 15;
      if (i.address.startsWith("192.168.")) score += 10; else if (i.address.startsWith("10.")) score += 6; else if (/^172\.(1[6-9]|2\d|3[01])\./.test(i.address)) score += 2;
      return { name: i.name, address: i.address, virtual, score };
    })
    .sort((a, b) => b.score - a.score);
}

export function lanCandidates() {
  const flat = Object.entries(os.networkInterfaces()).flatMap(([name, arr]) => (arr || []).map((a) => ({ name, ...a })));
  return rank(flat);
}

export function findAdb() {
  const exe = process.platform === "win32" ? "adb.exe" : "adb";
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const p = sdk && path.join(sdk, "platform-tools", exe);
  return p && fs.existsSync(p) ? p : "adb";
}
