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
