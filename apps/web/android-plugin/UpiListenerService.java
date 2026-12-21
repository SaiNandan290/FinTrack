package app.fintrack.mobile;

import android.app.Notification;
import android.content.ComponentName;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads payment notifications from an allow-list of UPI / banking apps only (never SMS or other apps),
 * parses them on-device - payments made and money received - and stores {id, amount, timestamp, merchant, mode,
 * direction}. Payment requests are never treated as money received. Raw text is never persisted or logged.
 */
public class UpiListenerService extends NotificationListenerService {
    private static final Set<String> ALLOWED = new HashSet<>(Arrays.asList(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app",                         // PhonePe
        "net.one97.paytm",                         // Paytm
        "in.org.npci.upiapp",                      // BHIM
        "in.amazon.mShop.android.shopping",        // Amazon Pay
        "com.dreamplug.androidapp",                // CRED
        "com.idfcfirstbank.optimus", // IDFC FIRST Bank app (package name from memory - unverified; use Allow this app if it differs)
        "com.snapwork.hdfc", "com.sbi.SBIFreedomPlus", "com.csam.icici.bank.imobile", "com.axis.mobile", "com.msf.kbank.mobile"
    ));

    private boolean isDebuggable() { return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }

    /** Real payment apps always; the adb shell only in debug builds (for emulator testing - never in a release build). */
    private boolean isAllowed(String pkg) {
        if (ALLOWED.contains(pkg) || UpiStore.extraApps(getApplicationContext()).contains(pkg)) return true;
        return isDebuggable() && "com.android.shell".equals(pkg);
    }

    @Override
    public void onListenerConnected() { UpiStore.setConnected(getApplicationContext(), System.currentTimeMillis()); }

    @Override
    public void onListenerDisconnected() {
        if (Build.VERSION.SDK_INT >= 24) requestRebind(new ComponentName(this, UpiListenerService.class));
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;
        boolean allowed = isAllowed(pkg);
        // Release builds never look inside notifications of apps that are not on the allow-list.
        if (!allowed && !isDebuggable()) return;
        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        Bundle x = n.extras;
        CharSequence title = x.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence big = x.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence text = big != null ? big : x.getCharSequence(Notification.EXTRA_TEXT);
        String t = title == null ? null : BankSmsParser.clip(title.toString()), b = text == null ? null : BankSmsParser.clip(text.toString());
        if (!allowed) {
            // debug builds only: note the PACKAGE NAME of unlisted apps that post payment-looking notifications, so it can be added
            if (UpiParser.mentionsAmount(t, b)) UpiStore.addLog(getApplicationContext(), pkg, "unlisted_app");
            return;
        }
        UpiParser.Parsed p = UpiParser.parseAny(t, b);
        if (p == null) { UpiStore.addLog(getApplicationContext(), pkg, UpiParser.explainAny(t, b)); return; }
        if (p.credit && !UpiStore.creditsEnabled(getApplicationContext())) { UpiStore.addLog(getApplicationContext(), pkg, "credit_off"); return; }
        try {
            // deterministic id => the same notification (e.g. re-posted/updated) never creates a second transaction
            String seed = pkg + "|" + sbn.getPostTime() + "|" + p.amount + (p.credit ? "|in" : "");
            String id = UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
            if (!UpiStore.markSeen(getApplicationContext(), id)) return; // re-posted / updated notification
            // same payment already captured from the bank SMS? (5-minute window, same amount, same direction)
            String dup = UpiStore.checkDuplicate(getApplicationContext(), "notification", p.credit, p.amount, sbn.getPostTime(), p.merchant);
            if (UpiStore.DUP_DROP.equals(dup)) { UpiStore.upgradeMode(getApplicationContext(), p.credit, p.amount, sbn.getPostTime(), p.mode); UpiStore.addLog(getApplicationContext(), pkg, "duplicate"); return; }
            JSONObject ev = new JSONObject()
                .put("id", id)
                .put("amount", p.amount)
                .put("timestamp", UpiStore.isoTime(sbn.getPostTime()))
                .put("merchant", p.merchant == null ? JSONObject.NULL : p.merchant)
                .put("mode", p.mode)
                .put("channel", "notification");
            if (p.credit) { ev.put("direction", "credit"); if (p.hint != null) ev.put("hint", p.hint); }
            if (dup != null) ev.put("review", dup);
            UpiStore.add(getApplicationContext(), ev);
            String base = p.credit ? "captured_in" : "captured";
            UpiStore.addLog(getApplicationContext(), pkg, dup == null ? base : base + "_review_" + dup);
        } catch (JSONException ignored) { }
    }
}
