import type { CapacitorConfig } from "@capacitor/cli";

const dev = process.env.CAP_DEV === "1"; // set by scripts/setup-android.mjs --dev

const config: CapacitorConfig = {
  appId: "app.fintrack.mobile",
  appName: "FinTrack",
  webDir: "dist",
  server: { androidScheme: dev ? "http" : "https", cleartext: dev },
  android: { allowMixedContent: dev },
};
export default config;
