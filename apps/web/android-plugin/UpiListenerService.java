package app.fintrack.mobile;

import android.app.Notification;
import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads payment notifications from an allow-list of UPI / banking apps only (never SMS or other apps),
 * parses them on-device, and stores {id, amount, timestamp, merchant, mode}. Raw text is never persisted or logged.
 */
public class UpiListenerService extends NotificationListenerService {
    private static final Set<String> ALLOWED = new HashSet<>(Arrays.asList(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app",                         // PhonePe
        "net.one97.paytm",                         // Paytm
        "in.org.npci.upiapp",                      // BHIM
        "in.amazon.mShop.android.shopping",        // Amazon Pay
        "com.dreamplug.androidapp",                // CRED
        "com.snapwork.hdfc", "com.sbi.SBIFreedomPlus", "com.csam.icici.bank.imobile", "com.axis.mobile", "com.msf.kbank.mobile"
    ));

    /** Real payment apps always; the adb shell only in debug builds (for emulator testing - never in a release build). */
    private boolean isAllowed(String pkg) {
        if (ALLOWED.contains(pkg)) return true;
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        return debuggable && "com.android.shell".equals(pkg);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !isAllowed(sbn.getPackageName())) return;
        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        Bundle x = n.extras;
        CharSequence title = x.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence big = x.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence text = big != null ? big : x.getCharSequence(Notification.EXTRA_TEXT);
        UpiParser.Parsed p = UpiParser.parse(title == null ? null : title.toString(), text == null ? null : text.toString());
        if (p == null) return;
        try {
            // deterministic id => the same notification (e.g. re-posted/updated) never creates a second transaction
            String seed = sbn.getPackageName() + "|" + sbn.getPostTime() + "|" + p.amount;
            JSONObject ev = new JSONObject()
                .put("id", UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString())
                .put("amount", p.amount)
                .put("timestamp", new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new Date(sbn.getPostTime())))
                .put("merchant", p.merchant == null ? JSONObject.NULL : p.merchant)
                .put("mode", "UPI");
            UpiStore.add(getApplicationContext(), ev);
        } catch (JSONException ignored) { }
    }
}
