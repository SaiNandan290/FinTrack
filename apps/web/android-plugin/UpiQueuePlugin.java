package app.fintrack.mobile;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONException;

/** JS bridge: the WebView uploads queued events with its own auth token; native code never sees credentials. */
@CapacitorPlugin(name = "UpiQueue", permissions = { @Permission(alias = "sms", strings = { Manifest.permission.RECEIVE_SMS }) })
public class UpiQueuePlugin extends Plugin {

    // ---- Share -> FinTrack ("Compare before you buy") ------------------------------------------------------------
    // Text shared from another app is kept in memory only until FinTrack's own page takes it. It is never written to
    // disk, never logged and never sent anywhere by the native code; the page cleans it on the phone.
    private static final int MAX_SHARE = 1000;
    private String pendingShare;
    private boolean pendingPictureOnly;

    @Override
    public void load() {
        if (getActivity() != null && takeShareIntent(getActivity().getIntent())) {
            getActivity().setIntent(new Intent(Intent.ACTION_MAIN)); // don't re-read it if the screen is re-created
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (takeShareIntent(intent)) {
            if (getActivity() != null) getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
            notifyListeners("shareReceived", new JSObject()); // no text in the event; the page asks for it
        }
    }

    private boolean takeShareIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        String type = intent.getType();
        boolean picture = type != null && type.startsWith("image/"); // only reachable when the user turned picture shares on
        if (type == null || !(type.startsWith("text/") || picture)) return false;
        // Only the text that comes with a share is read. A shared picture itself (EXTRA_STREAM) is never opened.
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        String all = ((subject == null ? "" : subject) + " " + (text == null ? "" : text.toString())).trim();
        if (all.isEmpty()) {
            if (!picture) return false;
            pendingShare = null; pendingPictureOnly = true; // tell the page there was nothing to compare
            return true;
        }
        pendingShare = all.length() > MAX_SHARE ? all.substring(0, MAX_SHARE) : all;
        pendingPictureOnly = false;
        return true;
    }

    // ---- "Show FinTrack when sharing pictures" (off by default). Some apps (e.g. Blinkit) share a product picture
    // with its name/link attached, so FinTrack must accept picture shares to appear in their Share menu. This turns a
    // separate Share entry on or off; with it off, FinTrack never appears when sharing photos.
    private ComponentName pictureShareEntry() {
        return new ComponentName(getContext().getPackageName(), UpiQueuePlugin.class.getPackage().getName() + ".SharePictureAlias");
    }

    @PluginMethod
    public void getPictureShare(PluginCall call) {
        int st = getContext().getPackageManager().getComponentEnabledSetting(pictureShareEntry());
        call.resolve(new JSObject().put("enabled", st == android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED));
    }

    @PluginMethod
    public void setPictureShare(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        try {
            getContext().getPackageManager().setComponentEnabledSetting(pictureShareEntry(),
                on ? android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED : android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                android.content.pm.PackageManager.DONT_KILL_APP);
        } catch (IllegalArgumentException | SecurityException e) { call.reject("not available"); return; }
        call.resolve(new JSObject().put("enabled", on));
    }

    /** Hands the shared text to the page once, then forgets it. */
    @PluginMethod
    public void takeShare(PluginCall call) {
        JSObject o = new JSObject();
        if (pendingShare != null) o.put("text", pendingShare);
        if (pendingPictureOnly) o.put("pictureOnly", true);
        pendingShare = null;
        pendingPictureOnly = false;
        call.resolve(o);
    }

    // ---- Open another shopping / food-delivery app (rules in CompareApps: fixed apps, https, own hosts only) ----
    @PluginMethod
    public void openApp(PluginCall call) {
        String app = call.getString("app"), url = call.getString("url");
        String pkg = CompareApps.packageOf(app);
        if (pkg == null || !CompareApps.allowedLink(url, CompareApps.hostsOf(app))) { call.reject("not allowed"); return; }
        Uri u = Uri.parse(url);
        if (u == null || !"https".equals(u.getScheme()) || u.getHost() == null || !CompareApps.hostsOf(app).contains(u.getHost().toLowerCase())) {
            call.reject("not allowed"); return;
        }
        String opened;
        try {
            getContext().startActivity(new Intent(Intent.ACTION_VIEW, u).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            opened = "app";
        } catch (ActivityNotFoundException | SecurityException e) {
            Intent launch = getContext().getPackageManager() == null ? null : getContext().getPackageManager().getLaunchIntentForPackage(pkg);
            try {
                if (launch != null) { getContext().startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); opened = "app_home"; }
                else { getContext().startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); opened = "browser"; }
            } catch (ActivityNotFoundException | SecurityException e2) { call.reject("could not open"); return; }
        }
        call.resolve(new JSObject().put("opened", opened));
    }
    @PluginMethod
    public void isAccessGranted(PluginCall call) {
        String enabled = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        boolean granted = enabled != null && enabled.contains(getContext().getPackageName());
        call.resolve(new JSObject().put("granted", granted));
    }

    @PluginMethod
    public void openAccessSettings(PluginCall call) {
        Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Tells the phone which account is signed in. This does NOT change which account the phone records for (the pin). */
    @PluginMethod
    public void setOwner(PluginCall call) {
        String owner = call.getString("owner", "");
        if (!CapturePin.isAccountId(owner)) { call.reject("bad account id"); return; }
        UpiStore.setOwner(getContext(), owner);
        call.resolve();
    }

    // ---- "This phone": which account the phone records payments for (see UpiStore / CapturePin) ---------------------
    private static final String NOT_YOURS = "Only the account this phone records for can change this";

    /** State for the signed-in account `owner`. The owner's account id is returned only so the page can ask the server
     *  to check that owner's password; it is never shown. The phone name is shown to whoever is signed in. */
    @PluginMethod
    public void getPin(PluginCall call) {
        String me = call.getString("owner", "");
        String pin = UpiStore.pin(getContext());
        JSObject o = new JSObject().put("pinned", !pin.isEmpty()).put("mine", !pin.isEmpty() && pin.equals(me))
            .put("name", UpiStore.pinName(getContext())).put("since", UpiStore.pinSince(getContext()))
            .put("captureOn", UpiStore.captureOn(getContext())).put("server", UpiStore.pinServer(getContext()));
        if (!pin.isEmpty() && !pin.equals(me)) o.put("pinId", pin);
        call.resolve(o);
    }

    private void pinResult(PluginCall call, String verdict) {
        switch (verdict) {
            case "ok": call.resolve(); break;
            case "bad_name": call.reject("Use 1-30 letters, numbers or spaces - no email address or phone number"); break;
            case "held_by_other": call.reject("This phone records payments for another account"); break;
            case "pin_changed": call.reject("This phone's account changed - reopen Settings"); break;
            case "other_server": call.reject("This phone records for an account on a different FinTrack server - switch back to that server to change it"); break;
            case "bad_server": call.reject("Could not confirm which FinTrack server you are signed in to - sign in again"); break;
            default: call.reject("bad account id");
        }
    }

    /** Take the pin when no account holds it (or rename it when you hold it). The signed-in account only. */
    @PluginMethod
    public void claimPin(PluginCall call) {
        String who = call.getString("owner", "");
        if (!who.equals(UpiStore.owner(getContext()))) { call.reject("bad account id"); return; }
        pinResult(call, UpiStore.claimPin(getContext(), who, call.getString("name", ""), call.getString("server", "")));
    }

    /** Called only after the server confirmed the current owner's password (POST /upi/phone-handover), or that the
     *  owner's account no longer exists (POST /upi/phone-orphan) - and only if it is the server the link was made on. */
    @PluginMethod
    public void handOverPin(PluginCall call) {
        String to = call.getString("owner", "");
        if (!to.equals(UpiStore.owner(getContext()))) { call.reject("bad account id"); return; }
        pinResult(call, UpiStore.handOverPin(getContext(), call.getString("from", ""), to, call.getString("name", ""), call.getString("server", "")));
    }

    /** "Stop recording on this phone" - the owner only. Its waiting payments stay with it. */
    @PluginMethod
    public void releasePin(PluginCall call) {
        String who = call.getString("owner", "");
        if (!who.equals(UpiStore.owner(getContext())) || !UpiStore.releasePin(getContext(), who)) { call.reject(NOT_YOURS); return; }
        call.resolve();
    }

    /** Queued payments of ONE account only - the caller must say which account is signed in. */
    @PluginMethod
    public void getPending(PluginCall call) {
        String owner = call.getString("owner", "");
        JSArray arr = new JSArray();
        org.json.JSONArray cur = UpiStore.list(getContext(), owner);
        for (int i = 0; i < cur.length(); i++) arr.put(cur.opt(i));
        call.resolve(new JSObject().put("events", arr));
    }

    /** Deletes every queued payment of an account (after that account was deleted). */
    @PluginMethod
    public void purgeOwner(PluginCall call) {
        UpiStore.purgeOwner(getContext(), call.getString("owner", ""));
        call.resolve();
    }

    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        JSArray arr = new JSArray();
        org.json.JSONArray l = UpiStore.log(getContext());
        for (int i = 0; i < l.length(); i++) arr.put(l.opt(i));
        JSArray trusted = new JSArray();
        for (String t : UpiStore.trustedSenders(getContext())) trusted.put(t);
        call.resolve(new JSObject().put("log", arr).put("connectedAt", UpiStore.connectedAt(getContext())).put("trustedSenders", trusted));
    }

    /** "Always trust this sender": its bank alerts count immediately from now on. */
    @PluginMethod
    public void trustSender(PluginCall call) {
        if (!UpiStore.mayConfigure(getContext())) { call.reject(NOT_YOURS); return; }
        if (UpiStore.trustSender(getContext(), call.getString("sender", ""))) call.resolve();
        else call.reject("That is not an SMS sender code (example: JD-ABCBNK)");
    }

    @PluginMethod
    public void untrustSender(PluginCall call) {
        if (!UpiStore.mayConfigure(getContext())) { call.reject(NOT_YOURS); return; }
        UpiStore.untrustSender(getContext(), call.getString("sender", ""));
        call.resolve();
    }

    @PluginMethod
    public void getAllowedApps(PluginCall call) {
        JSArray arr = new JSArray();
        for (String p : UpiStore.extraApps(getContext())) arr.put(p);
        call.resolve(new JSObject().put("apps", arr));
    }

    @PluginMethod
    public void allowApp(PluginCall call) {
        if (!UpiStore.mayConfigure(getContext())) { call.reject(NOT_YOURS); return; }
        if (UpiStore.addApp(getContext(), call.getString("pkg"))) call.resolve();
        else call.reject("That is not a valid Android package name (example: com.example.bank)");
    }

    @PluginMethod
    public void removeApp(PluginCall call) {
        if (!UpiStore.mayConfigure(getContext())) { call.reject(NOT_YOURS); return; }
        UpiStore.removeApp(getContext(), call.getString("pkg"));
        call.resolve();
    }

    @PluginMethod
    public void getLocalAddresses(PluginCall call) {
        JSArray arr = new JSArray();
        try {
            java.util.Enumeration<java.net.NetworkInterface> en = java.net.NetworkInterface.getNetworkInterfaces();
            while (en != null && en.hasMoreElements()) {
                java.net.NetworkInterface ni = en.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                java.util.Enumeration<java.net.InetAddress> ad = ni.getInetAddresses();
                while (ad.hasMoreElements()) {
                    java.net.InetAddress a = ad.nextElement();
                    if (a instanceof java.net.Inet4Address && !a.isLoopbackAddress() && !a.isLinkLocalAddress()) {
                        arr.put(new JSObject().put("name", ni.getName()).put("address", a.getHostAddress()));
                    }
                }
            }
        } catch (Exception ignored) { }
        call.resolve(new JSObject().put("addresses", arr));
    }

    /** Runs the parser on text the user pasted. Nothing is stored, logged or sent anywhere. */
    @PluginMethod
    public void testSms(PluginCall call) {
        String text = call.getString("text", "");
        text = BankSmsParser.clip(text);
        String sender = call.getString("sender", "");
        JSObject o = new JSObject().put("result", BankSmsParser.explainAny(text)).put("masked", BankSmsParser.maskForSharing(text));
        if (sender != null && !sender.trim().isEmpty()) {
            boolean business = BankSmsParser.isBankSender(sender) && !BankSmsParser.isPromotional(sender);
            boolean known = business && (BankSmsParser.isKnownBank(sender) || UpiStore.trustedSenders(getContext()).contains(BankSmsParser.senderCode(sender)));
            o.put("sender", !business ? "ignored" : known ? "known" : BankSmsParser.looksLikeBankAlert(text) ? "new" : "not_bank");
        }
        BankSmsParser.Parsed p = BankSmsParser.parseAny(text);
        String reason = p != null && p.credit ? (BankSmsParser.hasMaskedAccount(text) ? null : "unclear_wording") : BankSmsParser.reviewReason(text);
        if (reason != null) o.put("review", reason);
        if (p != null) {
            o.put("amount", p.amount);
            o.put("direction", p.credit ? "credit" : "debit");
            o.put("mode", p.mode);
            if (p.hint != null) o.put("hint", p.hint);
            if (p.receiver != null) o.put("receiver", p.receiver);
            o.put("rrnFound", p.rrn != null);
        }
        call.resolve(o);
    }

    private JSObject smsStatus() {
        return new JSObject()
            .put("granted", getPermissionState("sms") == PermissionState.GRANTED)
            .put("enabled", UpiStore.smsEnabled(getContext()));
    }

    @PluginMethod
    public void getSmsStatus(PluginCall call) { call.resolve(smsStatus()); }

    /** Asks Android for RECEIVE_SMS (receive only - the app never gets READ_SMS, so it cannot browse old messages). */
    @PluginMethod
    public void requestSmsPermission(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) { call.resolve(smsStatus()); return; }
        requestPermissionForAlias("sms", call, "smsPermissionCallback");
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) { call.resolve(smsStatus()); }

    @PluginMethod
    public void setSmsEnabled(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (!UpiStore.mayConfigure(getContext())) { call.reject(NOT_YOURS); return; }
        // turning capture on links the phone to you first (name it), so payments never go to an account by accident
        if (on && !UpiStore.owner(getContext()).equals(UpiStore.pin(getContext()))) { call.reject("Name this phone first"); return; }
        if (on && getPermissionState("sms") != PermissionState.GRANTED) { call.reject("SMS permission not granted"); return; }
        UpiStore.setSmsEnabled(getContext(), on);
        call.resolve(smsStatus());
    }

    /** Log money received as income (on by default). Needs no extra permission: it uses the same SMS / notification access. */
    @PluginMethod
    public void getCredits(PluginCall call) { call.resolve(new JSObject().put("enabled", UpiStore.creditsEnabled(getContext()))); }

    @PluginMethod
    public void setCreditsEnabled(PluginCall call) {
        if (!UpiStore.mayConfigure(getContext())) { call.reject(NOT_YOURS); return; }
        UpiStore.setCreditsEnabled(getContext(), Boolean.TRUE.equals(call.getBoolean("enabled", true)));
        call.resolve(new JSObject().put("enabled", UpiStore.creditsEnabled(getContext())));
    }

    @PluginMethod
    public void clearLog(PluginCall call) {
        UpiStore.clearLog(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clearPending(PluginCall call) {
        Set<String> ids = new HashSet<>();
        try {
            JSArray a = call.getArray("ids");
            if (a != null) for (int i = 0; i < a.length(); i++) ids.add(a.getString(i));
        } catch (JSONException e) { call.reject("bad ids"); return; }
        UpiStore.remove(getContext(), call.getString("owner", ""), ids);
        call.resolve();
    }
}
