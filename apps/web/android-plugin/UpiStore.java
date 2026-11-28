package app.fintrack.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** App-private queue of already-redacted events awaiting upload. Holds no raw notification text. */
final class UpiStore {
    private static final String PREFS = "fintrack_upi_queue";
    private static final String KEY = "events";
    private static final int MAX = 500;

    private UpiStore() {}

    private static SharedPreferences prefs(Context c) { return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private static JSONArray readArr(Context c, String key) {
        try { return new JSONArray(prefs(c).getString(key, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    static synchronized JSONArray list(Context c) { return readArr(c, KEY); }

    // ---- diagnostics: which app, when, and a result code. Never notification text.
    static synchronized void addLog(Context c, String pkg, String result) {
        JSONArray cur = readArr(c, "log"), next = new JSONArray();
        for (int i = Math.max(0, cur.length() - 29); i < cur.length(); i++) next.put(cur.opt(i));
        try { next.put(new JSONObject().put("ts", System.currentTimeMillis()).put("pkg", pkg).put("result", result)); } catch (JSONException ignored) { }
        prefs(c).edit().putString("log", next.toString()).apply();
    }
    static synchronized JSONArray log(Context c) { return readArr(c, "log"); }
    static synchronized void clearLog(Context c) { prefs(c).edit().remove("log").apply(); }
    // ---- apps the user chose to allow (in addition to the built-in list)
    private static final java.util.regex.Pattern PKG = java.util.regex.Pattern.compile("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+$");
    static synchronized java.util.Set<String> extraApps(Context c) {
        java.util.Set<String> out = new java.util.LinkedHashSet<>();
        JSONArray a = readArr(c, "extra_apps");
        for (int i = 0; i < a.length(); i++) { String v = a.optString(i, ""); if (!v.isEmpty()) out.add(v); }
        return out;
    }
    static synchronized boolean addApp(Context c, String pkg) {
        if (pkg == null) return false;
        pkg = pkg.trim();
        if (pkg.length() > 150 || !PKG.matcher(pkg).matches() || pkg.equals(c.getPackageName())) return false;
        java.util.Set<String> cur = extraApps(c);
        cur.add(pkg);
        prefs(c).edit().putString("extra_apps", new JSONArray(cur).toString()).apply();
        return true;
    }
    static synchronized void removeApp(Context c, String pkg) {
        java.util.Set<String> cur = extraApps(c);
        cur.remove(pkg);
        prefs(c).edit().putString("extra_apps", new JSONArray(cur).toString()).apply();
    }
    // ---- bank SMS capture: opt-in switch + de-duplication ids derived with a per-install secret
    static boolean smsEnabled(Context c) { return prefs(c).getBoolean("sms_enabled", false); }
    static void setSmsEnabled(Context c, boolean on) { prefs(c).edit().putBoolean("sms_enabled", on).apply(); }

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

    static void setConnected(Context c, long ts) { prefs(c).edit().putLong("connected_at", ts).apply(); }
    static long connectedAt(Context c) { return prefs(c).getLong("connected_at", 0L); }

    static synchronized void add(Context c, JSONObject ev) {
        JSONArray cur = list(c);
        try {
            for (int i = 0; i < cur.length(); i++) if (ev.getString("id").equals(cur.getJSONObject(i).optString("id"))) return; // de-dupe
        } catch (JSONException ignored) { return; }
        JSONArray next = new JSONArray();
        int start = Math.max(0, cur.length() - (MAX - 1));
        for (int i = start; i < cur.length(); i++) next.put(cur.opt(i));
        next.put(ev);
        prefs(c).edit().putString(KEY, next.toString()).apply();
    }

    static synchronized void remove(Context c, java.util.Set<String> ids) {
        JSONArray cur = list(c), keep = new JSONArray();
        for (int i = 0; i < cur.length(); i++) {
            JSONObject o = cur.optJSONObject(i);
            if (o != null && !ids.contains(o.optString("id"))) keep.put(o);
        }
        prefs(c).edit().putString(KEY, keep.toString()).apply();
    }
}
