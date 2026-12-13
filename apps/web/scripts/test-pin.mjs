// Phone-name rules (src/lib/phoneName.ts) must match the phone's (CapturePin.java): same table, same answers.
import { readFileSync } from "node:fs";
import { cleanPhoneName } from "../.tmp/phoneName.mjs";
let fail = 0, n = 0;
const unesc = (s) => s.replaceAll("\\s", " ").replace(/\\u([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
for (const line of readFileSync(new URL("../android-plugin/test/phone-names.tsv", import.meta.url), "utf8").split("\n")) {
  if (line.startsWith("#") || !line.includes("\t")) continue;
  const [inp, exp] = line.split("\t");
  const want = exp === "-" ? null : unesc(exp), got = cleanPhoneName(unesc(inp));
  n++;
  if (got !== want) { fail++; console.log(`FAIL [${inp}] got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
}
if (n < 25) { fail++; console.log("FAIL too few cases read"); }
if (cleanPhoneName(null) !== null || cleanPhoneName(undefined) !== null) { fail++; console.log("FAIL null"); }
console.log(fail ? `${fail} PHONE-NAME TEST(S) FAILED` : `ALL ${n + 1} PHONE-NAME TESTS PASSED`);
process.exit(fail ? 1 : 0);
