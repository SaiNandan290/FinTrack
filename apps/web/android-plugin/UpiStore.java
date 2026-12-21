package app.fintrack.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * App-private queue of already-redacted events awaiting upload. Holds no raw notification or SMS text.
 *
 * Every event is linked to the FinTrack account this phone records for (the "pin" = that account's random
 * account_id, never the e-mail). The pin is set when an account turns payment capture on, and it does NOT follow
 * whoever signs in: it moves only when its owner lets go, when another account proves it knows the owner's password
 * (checked by the server), or when the owner's account is deleted. Only the linked account can read or upload its
 * events, so someone else signing in on this phone never sees or receives them. Capture keeps working while signed
 * out or while another account is signed in; those payments wait for the pinned account's next sign-in.
 * Events captured while no account holds the pin wait unassigned and go to the next account that takes the pin.
 */
final class UpiStore {
    private static final String PREFS = "fintrack_upi_queue";
    private static final String KEY = "events";
    private static final int MAX = 500;
    private static final long DUP_WINDOW_MS = 5 * 60_000L;

    private UpiStore() {}

    private static SharedPreferences prefs(Context c) { return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private static JSONArray readArr(Context c, String key) {
        try { return new JSONArray(prefs(c).getString(key, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    // ---- signed-in account (told by the app after each sign-in; used only to decide who may change capture settings)
    static synchronized String owner(Context c) { return prefs(c).getString("owner", ""); }

    /** Called by the app after sign-in. Does NOT move the pin: payments keep going to the account this phone records for. */
    static synchronized void setOwner(Context c, String owner) {
        ensurePinMigrated(c); // before the first sign-in after this update, so the account the phone remembered keeps it
        prefs(c).edit().putString("owner", owner == null ? "" : owner).apply();
    }

    // ---- the pin: which account this phone records payments for
    static synchronized String pin(Context c) { ensurePinMigrated(c); return prefs(c).getString("pin", ""); }
    static synchronized String pinName(Context c) { return prefs(c).getString("pin_name", ""); }
    /** Public identity key of the server the link was made on: a switch is accepted only from that same server. */
    static synchronized String pinServer(Context c) { return prefs(c).getString("pin_server", ""); }
    static synchronized long pinSince(Context c) { return prefs(c).getLong("pin_since", 0L); }

    /** Is payment capture on at all (notification access granted, or bank SMS capture switched on)? */
    static boolean captureOn(Context c) {
        if (smsEnabled(c)) return true;
        String enabled = android.provider.Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return enabled != null && enabled.contains(c.getPackageName());
    }

    /**
     * Phones updated from a version without pins: if capture is on, the account the phone already remembered keeps
     * recording (its name is asked for the next time it opens the app). Runs once.
     */
    private static void ensurePinMigrated(Context c) {
        SharedPreferences p = prefs(c);
        if (p.contains("pin")) return;
        String prev = p.getString("owner", "");
        if (CapturePin.isAccountId(prev) && captureOn(c)) {
            p.edit().putString("pin", prev).putString("pin_name", "").putLong("pin_since", System.currentTimeMillis()).apply();
            adoptUnassigned(c, prev);
        } else {
            p.edit().putString("pin", "").apply();
        }
    }

    private static void adoptUnassigned(Context c, String owner) {
        JSONArray cur = readArr(c, KEY), next = new JSONArray();
        for (int i = 0; i < cur.length(); i++) {
            JSONObject o = cur.optJSONObject(i);
            if (o == null) continue;
            try { if (o.optString("owner", "").isEmpty()) o.put("owner", owner); } catch (JSONException ignored) { }
            next.put(o);
        }
        prefs(c).edit().putString(KEY, next.toString()).apply();
    }

    /** Take the pin (no one holds it) or rename it (you hold it). Returns CapturePin.claim()'s verdict, or "bad_name". */
    static synchronized String claimPin(Context c, String who, String rawName, String server) {
        String verdict = CapturePin.claim(pin(c), who);
        if (!"ok".equals(verdict)) return verdict;
        String name = CapturePin.cleanName(rawName);
        if (name == null) return "bad_name";
        if (!CapturePin.isServerKey(server)) return "bad_server";
        boolean isNew = !who.equals(prefs(c).getString("pin", ""));
        SharedPreferences.Editor e = prefs(c).edit().putString("pin", who).putString("pin_name", name);
        if (isNew) e.putLong("pin_since", System.currentTimeMillis()).putString("pin_server", server);
        else if (pinServer(c).isEmpty()) e.putString("pin_server", server); // links from older versions learn their server
        e.apply();
        adoptUnassigned(c, who);
        return "ok";
    }

    /**
     * Moves the pin from `from` to `to` - only after the server confirmed that the person knows `from`'s password.
     * Payments already waiting for `from` stay with `from`; only new payments go to `to`.
     */
    static synchronized String handOverPin(Context c, String from, String to, String rawName, String server) {
        if (!CapturePin.isAccountId(from) || !CapturePin.isAccountId(to) || from.equals(to)) return "bad_account";
        if (!from.equals(pin(c))) return "pin_changed";
        String name = CapturePin.cleanName(rawName);
        if (name == null) return "bad_name";
        if (!CapturePin.isServerKey(server)) return "bad_server";
        if (!pinServer(c).isEmpty() && !pinServer(c).equals(server)) return "other_server"; // confirmed by a different server: refused
        prefs(c).edit().putString("pin", to).putString("pin_name", name).putLong("pin_since", System.currentTimeMillis())
            .putString("pin_server", server).apply();
        return "ok";
    }

    /** The owner lets go ("Stop recording on this phone"). Its waiting payments stay with it. */
    static synchronized boolean releasePin(Context c, String who) {
        if (!CapturePin.isAccountId(who) || !who.equals(pin(c))) return false;
        prefs(c).edit().putString("pin", "").remove("pin_name").remove("pin_since").remove("pin_server").apply();
        return true;
    }

    /** May the signed-in account change capture settings? (No one holds the pin, or it holds it.) */
    static synchronized boolean mayConfigure(Context c) { return CapturePin.mayConfigure(pin(c), owner(c)); }

    /** Events of one account, WITHOUT the internal owner field (the server rejects unknown fields). */
    static synchronized JSONArray list(Context c, String owner) {
        JSONArray cur = readArr(c, KEY), out = new JSONArray();
        if (owner == null || owner.isEmpty()) return out;
        for (int i = 0; i < cur.length(); i++) {
            JSONObject o = cur.optJSONObject(i);
            if (o == null || !owner.equals(o.optString("owner", ""))) continue;
            try {
                JSONObject copy = new JSONObject(o.toString());
                copy.remove("owner");
                out.put(copy);
            } catch (JSONException ignored) { }
        }
        return out;
    }

    /** Removes every queued event of an account, and its pin (used when that account is deleted). */
    static synchronized void purgeOwner(Context c, String owner) {
        if (owner == null || owner.isEmpty()) return;
        if (owner.equals(pin(c))) prefs(c).edit().putString("pin", "").remove("pin_name").remove("pin_since").remove("pin_server").apply();
        JSONArray cur = readArr(c, KEY), keep = new JSONArray();
        for (int i = 0; i < cur.length(); i++) {
            JSONObject o = cur.optJSONObject(i);
            if (o != null && !owner.equals(o.optString("owner", ""))) keep.put(o);
        }
        prefs(c).edit().putString(KEY, keep.toString()).apply();
    }

    // ---- diagnostics: which app/sender, when, and a result code. Never notification or SMS text.
    static synchronized void addLog(Context c, String pkg, String result) {
        JSONArray cur = readArr(c, "log"), next = new JSONArray();
        for (int i = Math.max(0, cur.length() - 29); i < cur.length(); i++) next.put(cur.opt(i));
        try { next.put(new JSONObject().put("ts", System.currentTimeMillis()).put("pkg", pkg).put("result", result)); } catch (JSONException ignored) { }
        prefs(c).edit().putString("log", next.toString()).apply();
    }
    static synchronized JSONArray log(Context c) { return readArr(c, "log"); }
    static synchronized void clearLog(Context c) { prefs(c).edit().remove("log").apply(); }

    // ---- apps the user chose to allow (in addition to the built-in list)
    private static final Pattern PKG = Pattern.compile("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+$");
    static synchronized Set<String> extraApps(Context c) { return readSet(c, "extra_apps"); }
    static synchronized boolean addApp(Context c, String pkg) {
        if (pkg == null) return false;
        pkg = pkg.trim();
        if (pkg.length() > 150 || !PKG.matcher(pkg).matches() || pkg.equals(c.getPackageName())) return false;
        Set<String> cur = extraApps(c);
        cur.add(pkg);
        writeSet(c, "extra_apps", cur);
        return true;
    }
    static synchronized void removeApp(Context c, String pkg) {
        Set<String> cur = extraApps(c);
        cur.remove(pkg);
        writeSet(c, "extra_apps", cur);
    }

    // ---- SMS senders the user marked "always trust" (in addition to the built-in bank list)
    private static final Pattern CODE = Pattern.compile("^[A-Z0-9]{3,10}$");
    static synchronized Set<String> trustedSenders(Context c) { return readSet(c, "trusted_senders"); }
    static synchronized boolean trustSender(Context c, String address) {
        String code = BankSmsParser.senderCode(address);
        if (!CODE.matcher(code).matches() || !code.matches(".*[A-Z].*")) return false;
        Set<String> cur = trustedSenders(c);
        cur.add(code);
        writeSet(c, "trusted_senders", cur);
        return true;
    }
    static synchronized void untrustSender(Context c, String address) {
        Set<String> cur = trustedSenders(c);
        cur.remove(BankSmsParser.senderCode(address));
        writeSet(c, "trusted_senders", cur);
    }

    private static Set<String> readSet(Context c, String key) {
        Set<String> out = new LinkedHashSet<>();
        JSONArray a = readArr(c, key);
        for (int i = 0; i < a.length(); i++) { String v = a.optString(i, ""); if (!v.isEmpty()) out.add(v); }
        return out;
    }
    private static void writeSet(Context c, String key, Set<String> v) { prefs(c).edit().putString(key, new JSONArray(v).toString()).apply(); }

    // ---- bank SMS capture: opt-in switch + de-duplication ids derived with a per-install secret
    static boolean smsEnabled(Context c) { return prefs(c).getBoolean("sms_enabled", false); }
    static void setSmsEnabled(Context c, boolean on) { prefs(c).edit().putBoolean("sms_enabled", on).apply(); }

    // ---- money received: logged as income by default; the user can switch it off (applies to SMS and notifications)
    static boolean creditsEnabled(Context c) { return prefs(c).getBoolean("credits_enabled", true); }
    static void setCreditsEnabled(Context c, boolean on) { prefs(c).edit().putBoolean("credits_enabled", on).apply(); }

    /** UUID-shaped id = HMAC-SHA256(per-install random secret, key). Stable for dedupe, not reversible to the RRN. */
    static synchronized String keyedId(Context c, String key) {
        try {
            String saltB64 = prefs(c).getString("id_salt", null);
            byte[] salt;
            if (saltB64 == null) {
                salt = new byte[32];
                new java.security.SecureRandom().nextBytes(salt);
                prefs(c).edit().putString("id_salt", android.util.Base64.encodeToString(salt, android.util.Base64.NO_WRAP)).apply();
            } else salt = android.util.Base64.decode(saltB64, android.util.Base64.NO_WRAP);
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new javax.crypto.spec.SecretKeySpec(salt, "HmacSHA256"));
            byte[] h = mac.doFinal(key.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            h[6] = (byte) ((h[6] & 0x0f) | 0x40);
            h[8] = (byte) ((h[8] & 0x3f) | 0x80);
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < 16; i++) { if (i == 4 || i == 6 || i == 8 || i == 10) b.append('-'); b.append(String.format("%02x", h[i])); }
            return b.toString();
        } catch (Exception e) {
            return java.util.UUID.randomUUID().toString();
        }
    }

    /** "2026-11-29T09:51:00+05:30" - local time WITH its UTC offset (works on every Android version). */
    static String isoTime(long when) {
        java.util.TimeZone tz = java.util.TimeZone.getDefault();
        int off = tz.getOffset(when) / 60000;
        String base = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new java.util.Date(when));
        return base + String.format(Locale.US, "%s%02d:%02d", off < 0 ? "-" : "+", Math.abs(off) / 60, Math.abs(off) % 60);
    }

    static void setConnected(Context c, long ts) { prefs(c).edit().putLong("connected_at", ts).apply(); }
    static long connectedAt(Context c) { return prefs(c).getLong("connected_at", 0L); }

    // ---- the same payment seen twice (payment-app notification AND bank SMS)
    static final String DUP_DROP = "drop";
    static final String DUP_REVIEW = "possible_duplicate";

    /**
     * Records this capture and checks it against recent captures from the OTHER channel (5-minute window, same amount,
     * same direction - money in is never matched with money out).
     * Returns null (new payment), DUP_DROP (clearly the same payment: skip it) or DUP_REVIEW (same amount and time
     * but the payee names disagree: keep it, but let the user check). Each earlier capture can be matched only once,
     * so two genuine equal payments are both kept.
     */
    static synchronized String checkDuplicate(Context c, String channel, double amount, long when, String merchant) {
        return checkDuplicate(c, channel, false, amount, when, merchant);
    }

    static synchronized String checkDuplicate(Context c, String channel, boolean credit, double amount, long when, String merchant) {
        JSONArray cur = readArr(c, "recent"), next = new JSONArray();
        String verdict = null;
        for (int i = 0; i < cur.length(); i++) {
            JSONObject o = cur.optJSONObject(i);
            if (o == null || Math.abs(when - o.optLong("ts")) > 3 * DUP_WINDOW_MS) continue; // prune old entries
            if (verdict == null && !o.optBoolean("used") && !channel.equals(o.optString("ch")) && credit == o.optBoolean("in")
                    && Math.abs(o.optDouble("amt") - amount) < 0.005 && Math.abs(when - o.optLong("ts")) <= DUP_WINDOW_MS) {
                verdict = BankSmsParser.namesAgree(merchant, o.optString("m", "")) ? DUP_DROP : DUP_REVIEW;
                try { o.put("used", true); } catch (JSONException ignored) { }
            }
            next.put(o);
        }
        if (verdict == null || DUP_REVIEW.equals(verdict)) {
            try { next.put(new JSONObject().put("ch", channel).put("amt", amount).put("ts", when).put("m", merchant == null ? "" : merchant).put("in", credit).put("used", verdict != null)); } catch (JSONException ignored) { }
        }
        prefs(c).edit().putString("recent", next.toString()).apply();
        return verdict;
    }

    /**
     * The same payment arrived a second time (bank SMS + payment-app notification) and was dropped as a duplicate.
     * If the copy still waiting to upload only knows "OTHER" and this one names the method (e.g. UPI), keep the better
     * one. Only the method changes; nothing already uploaded is touched.
     */
    static synchronized boolean upgradeMode(Context c, boolean credit, double amount, long when, String mode) {
        if (mode == null || "OTHER".equals(mode)) return false;
        JSONArray cur = readArr(c, KEY);
        for (int i = 0; i < cur.length(); i++) {
            JSONObject o = cur.optJSONObject(i);
            if (o == null || !"OTHER".equals(o.optString("mode", "OTHER"))) continue;
            if (credit != "credit".equals(o.optString("direction", "debit"))) continue;
            if (Math.abs(o.optDouble("amount") - amount) >= 0.005) continue;
            long ts = parseIso(o.optString("timestamp", ""));
            if (ts < 0 || Math.abs(ts - when) > DUP_WINDOW_MS) continue;
            try { o.put("mode", mode); } catch (JSONException e) { return false; }
            prefs(c).edit().putString(KEY, cur.toString()).apply();
            return true;
        }
        return false;
    }

    /** Reads isoTime()'s own format back ("2026-12-13T10:15:30+05:30"); -1 if it isn't that. */
    static long parseIso(String s) {
        if (s == null || !s.matches("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}[+-]\\d{2}:\\d{2}$")) return -1;
        try {
            java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US);
            f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            long base = f.parse(s.substring(0, 19)).getTime();
            int off = (Integer.parseInt(s.substring(20, 22)) * 60 + Integer.parseInt(s.substring(23, 25))) * 60_000;
            return s.charAt(19) == '+' ? base - off : base + off;
        } catch (java.text.ParseException | NumberFormatException e) { return -1; }
    }

    /** True if this id was already handled (read-only check). */
    static synchronized boolean wasSeen(Context c, String id) {
        JSONArray cur = readArr(c, "seen");
        for (int i = 0; i < cur.length(); i++) if (id.equals(cur.optString(i))) return true;
        return false;
    }

    /** False if this capture id was already handled (a re-posted notification), so it is not processed twice. */
    static synchronized boolean markSeen(Context c, String id) {
        JSONArray cur = readArr(c, "seen"), next = new JSONArray();
        for (int i = 0; i < cur.length(); i++) if (id.equals(cur.optString(i))) return false;
        for (int i = Math.max(0, cur.length() - 199); i < cur.length(); i++) next.put(cur.opt(i));
        next.put(id);
        prefs(c).edit().putString("seen", next.toString()).apply();
        return true;
    }

    /** Adds an event for the account this phone records for (unassigned if no account holds the pin). */
    static synchronized void add(Context c, JSONObject ev) {
        JSONArray cur = readArr(c, KEY);
        try {
            for (int i = 0; i < cur.length(); i++) if (ev.getString("id").equals(cur.getJSONObject(i).optString("id"))) return; // de-dupe
            ev.put("owner", pin(c));
        } catch (JSONException ignored) { return; }
        JSONArray next = new JSONArray();
        int start = Math.max(0, cur.length() - (MAX - 1));
        for (int i = start; i < cur.length(); i++) next.put(cur.opt(i));
        next.put(ev);
        prefs(c).edit().putString(KEY, next.toString()).apply();
    }

    /** Removes uploaded events - only those belonging to the given account. */
    static synchronized void remove(Context c, String owner, Set<String> ids) {
        JSONArray cur = readArr(c, KEY), keep = new JSONArray();
        for (int i = 0; i < cur.length(); i++) {
            JSONObject o = cur.optJSONObject(i);
            if (o != null && !(owner.equals(o.optString("owner", "")) && ids.contains(o.optString("id")))) keep.put(o);
        }
        prefs(c).edit().putString(KEY, keep.toString()).apply();
    }

    static Set<String> idsOf(JSONArray a) {
        Set<String> s = new HashSet<>();
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null) s.add(o.optString("id")); }
        return s;
    }
}
