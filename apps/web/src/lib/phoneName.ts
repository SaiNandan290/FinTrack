// "This phone": the name shown to other accounts that sign in on a phone, so they know whose payments it records.
// Same rules as android-plugin/CapturePin.java (both are run against android-plugin/test/phone-names.tsv).
// The name stays on the phone: it is never sent to the server and is not a username.
export const PHONE_NAME_MAX = 30;

/** Cleaned name, or null when it isn't allowed (empty, over 30 characters, looks like an email or phone number,
 *  or has symbols/emoji/control characters). Letters of any language, digits, spaces and . ' - _ & ( ) are fine. */
export function cleanPhoneName(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = raw.replace(/^[\u0000- ]+|[\u0000- ]+$/g, "").replace(/[ \t\n\u000b\f\r]+/g, " ");
  const chars = [...s];
  if (chars.length < 1 || chars.length > PHONE_NAME_MAX) return null;
  let digits = 0;
  for (const ch of chars) {
    if (/\p{Nd}/u.test(ch)) { digits++; continue; }
    if (/[\p{L}\p{Mn}\p{Mc}]/u.test(ch)) continue;
    if (" .'-_&()".includes(ch)) continue;
    return null;
  }
  return digits >= 7 ? null : s;
}

export const PHONE_NAME_HINT = "Shown to anyone who signs in on this phone. Avoid your full name; no email address or phone number.";
