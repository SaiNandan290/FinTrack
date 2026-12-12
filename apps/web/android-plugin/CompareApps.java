package app.fintrack.mobile;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Which apps "Compare before you buy" may open, and the strict link rule. Pure Java (no Android imports), so it is
 * unit-tested with the parsers. Only these apps can be opened, only with an https link on that app's own web address:
 * the page can't make the phone open anything else (no other apps, no other kinds of links).
 */
final class CompareApps {
    private CompareApps() {}
    private static final Map<String, List<String>> OPEN_APPS = new HashMap<>();
    private static final Map<String, String> OPEN_PKG = new HashMap<>();
    private static void openable(String id, String pkg, String... hosts) { OPEN_PKG.put(id, pkg); OPEN_APPS.put(id, Arrays.asList(hosts)); }
    static {
        openable("blinkit", "com.grofers.customerapp", "blinkit.com");
        openable("zepto", "com.zeptoconsumerapp", "www.zeptonow.com", "zeptonow.com");
        openable("instamart", "in.swiggy.android", "www.swiggy.com", "swiggy.com");
        openable("bigbasket", "com.bigbasket.mobileapp", "www.bigbasket.com", "bigbasket.com");
        openable("jiomart", "com.jpl.jiomart", "www.jiomart.com", "jiomart.com");
        openable("swiggy", "in.swiggy.android", "www.swiggy.com", "swiggy.com");
        openable("zomato", "com.application.zomato", "www.zomato.com", "zomato.com");
        openable("magicpin", "com.magicpin.local", "magicpin.in", "www.magicpin.in");
    }

    /**
     * Strict text check before Android parses the link: it must start with exactly "https://<allowed host>" followed by
     * "/", "?" or nothing, and contain only plain URL characters - no "@", backslashes, spaces or control characters.
     * (Android's parser and browsers disagree on links like "https://evil.com\\@blinkit.com"; rejecting such
     * characters outright means both always see the same, allowed host.)
     */
    static boolean allowedLink(String url, List<String> hosts) {
        if (url == null || hosts == null || url.length() > 600 || !url.matches("[A-Za-z0-9\\-._~:/?#\\[\\]!$&'()*+,;=%]+")) return false;
        if (url.indexOf('@') >= 0 || url.indexOf('\\') >= 0) return false;
        for (String h : hosts) {
            String base = "https://" + h;
            if (url.equals(base) || url.startsWith(base + "/") || url.startsWith(base + "?")) return true;
        }
        return false;
    }


    static String packageOf(String app) { return app == null ? null : OPEN_PKG.get(app); }
    static List<String> hostsOf(String app) { List<String> h = app == null ? null : OPEN_APPS.get(app); return h == null ? Collections.<String>emptyList() : h; }
}
