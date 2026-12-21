package app.fintrack.mobile; // test only: lives in test/sim, compiled by scripts/test-phone-pin.sh

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;

/** Runs the user's test case through the REAL UpiStore code with an in-memory phone. */
public class SimPin {
  static int fail = 0, checks = 0;
  static void t(String n, boolean c) { checks++; if (!c) { fail++; System.out.println("FAIL " + n); } else System.out.println("ok   " + n); }
  static int n(Context c, String who) { return UpiStore.list(c, who).length(); }
  static int k = 0;
  static final String SRV = "srvKeyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
  static void pay(Context c, double amt) throws Exception {
    UpiStore.add(c, new JSONObject().put("id", "00000000-0000-4000-8000-" + String.format("%012d", ++k)).put("amount", amt));
  }
  public static void main(String[] a) throws Exception {
    String EVIL = "attackerKeyBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=";
    String A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

    System.out.println("-- your test case, new install --");
    Context ph = new Context() {};
    UpiStore.setOwner(ph, A);                                  // A signs in
    t("nothing pinned before capture is turned on", UpiStore.pin(ph).isEmpty());
    t("a bad name is refused", "bad_name".equals(UpiStore.claimPin(ph, A, "sai@gmail.com", SRV)));
    t("A turns capture on and names the phone", "ok".equals(UpiStore.claimPin(ph, A, "  Sai's   phone ", SRV)));
    t("pinned to A as \"Sai's phone\"", A.equals(UpiStore.pin(ph)) && "Sai's phone".equals(UpiStore.pinName(ph)));
    pay(ph, 100);
    t("A's payment is A's", n(ph, A) == 1);
    /* A logs out: the app makes no native call */ pay(ph, 200);
    t("paid while signed out -> waits for A", n(ph, A) == 2);
    UpiStore.setOwner(ph, B);                                  // B signs in
    t("B signing in does not move the pin", A.equals(UpiStore.pin(ph)));
    pay(ph, 300);
    t("paid while B is signed in -> goes to A, not B", n(ph, A) == 3 && n(ph, B) == 0);
    t("B cannot just take the pin", "held_by_other".equals(UpiStore.claimPin(ph, B, "B phone", SRV)) && A.equals(UpiStore.pin(ph)));
    t("B cannot change capture settings", !UpiStore.mayConfigure(ph));
    t("B cannot release A's pin", !UpiStore.releasePin(ph, B) && A.equals(UpiStore.pin(ph)));
    t("B cannot delete A's waiting payments", true); UpiStore.purgeOwner(ph, B); t("...A still has 3", n(ph, A) == 3);
    UpiStore.setOwner(ph, A);
    t("A signs back in and sees all 3", n(ph, A) == 3);
    UpiStore.remove(ph, A, UpiStore.idsOf(stripIds(ph, A)));
    t("after upload A's queue is empty", n(ph, A) == 0);

    System.out.println("-- switching with A's password (server said yes) --");
    UpiStore.setOwner(ph, B);
    pay(ph, 50);                                               // still A's
    t("hand-over with a stale owner is refused", "pin_changed".equals(UpiStore.handOverPin(ph, C, B, "B phone", SRV)));
    t("hand-over needs a valid name", "bad_name".equals(UpiStore.handOverPin(ph, A, B, "9876543210", SRV)));
    t("a 'yes' from a DIFFERENT server is refused", "other_server".equals(UpiStore.handOverPin(ph, A, B, "Ravi's phone", EVIL)) && A.equals(UpiStore.pin(ph)));
    t("a malformed server key is refused", "bad_server".equals(UpiStore.handOverPin(ph, A, B, "Ravi's phone", "x y")));
    t("hand-over A -> B", "ok".equals(UpiStore.handOverPin(ph, A, B, "Ravi's phone", SRV)) && B.equals(UpiStore.pin(ph)));
    t("A's waiting payment stays with A", n(ph, A) == 1 && n(ph, B) == 0);
    pay(ph, 400);
    t("new payments go to B", n(ph, B) == 1 && n(ph, A) == 1);
    t("B may now change capture settings", UpiStore.mayConfigure(ph));
    UpiStore.setOwner(ph, A);
    t("A, now signed in, may not", !UpiStore.mayConfigure(ph));

    System.out.println("-- owner lets go, next account takes it --");
    UpiStore.setOwner(ph, B);
    t("B stops recording on this phone", UpiStore.releasePin(ph, B) && UpiStore.pin(ph).isEmpty());
    pay(ph, 500);
    t("paid while nobody holds the pin -> waits unassigned", n(ph, A) == 1 && n(ph, B) == 1 && n(ph, C) == 0);
    UpiStore.setOwner(ph, C);
    t("C takes the pin and gets the waiting payment", "ok".equals(UpiStore.claimPin(ph, C, "Office phone", SRV)) && n(ph, C) == 1);
    t("C renames it (keeps 'since')", sinceKept(ph, C));
    UpiStore.purgeOwner(ph, C);                                // C deletes their account
    t("deleting C clears the pin and C's payments", UpiStore.pin(ph).isEmpty() && n(ph, C) == 0 && n(ph, A) == 1 && n(ph, B) == 1);

    System.out.println("-- phone updated from the previous version (capture on, A remembered) --");
    Context old = new Context() {};
    old.store.put("owner", A); old.store.put("sms_enabled", true);
    old.store.put("events", "[{\"id\":\"x1\",\"amount\":10,\"owner\":\"" + A + "\"},{\"id\":\"x2\",\"amount\":20,\"owner\":\"\"}]");
    UpiStore.setOwner(old, B);                                 // B is the first to sign in after the update
    t("the remembered account A keeps the phone", A.equals(UpiStore.pin(old)) && UpiStore.pinName(old).isEmpty());
    t("A's queue is intact (+ the unassigned one)", n(old, A) == 2 && n(old, B) == 0);
    t("server not known yet for an old link", UpiStore.pinServer(old).isEmpty());
    UpiStore.setOwner(old, A);
    t("A names it: the link learns A's server", "ok".equals(UpiStore.claimPin(old, A, "Sai's phone", SRV)) && SRV.equals(UpiStore.pinServer(old)));
    UpiStore.setOwner(old, B);
    t("...after which another server can't take it", "other_server".equals(UpiStore.handOverPin(old, A, B, "B phone", EVIL)));

    System.out.println("-- updated phone with capture OFF --");
    Context off = new Context() {};
    off.store.put("owner", A);
    UpiStore.setOwner(off, B);
    t("no pin until someone turns capture on", UpiStore.pin(off).isEmpty());
    t("then B can take it", "ok".equals(UpiStore.claimPin(off, B, "B phone", SRV)));

    System.out.println("-- SMS + notification for one payment: the better payment method is kept --");
    Context dp = new Context() {};
    UpiStore.setOwner(dp, A); UpiStore.claimPin(dp, A, "Sai's phone", SRV);
    long now = 1765600000000L;
    t("time format reads back", UpiStore.parseIso(UpiStore.isoTime(now)) == now && UpiStore.parseIso("13/12/2026") == -1);
    UpiStore.add(dp, new JSONObject().put("id", "sms-1").put("amount", 249.0).put("timestamp", UpiStore.isoTime(now)).put("mode", "OTHER"));
    UpiStore.add(dp, new JSONObject().put("id", "sms-2").put("amount", 500.0).put("timestamp", UpiStore.isoTime(now)).put("mode", "OTHER").put("direction", "credit"));
    t("different amount: untouched", !UpiStore.upgradeMode(dp, false, 250.0, now + 20_000, "UPI"));
    t("money in vs money out: untouched", !UpiStore.upgradeMode(dp, true, 249.0, now + 20_000, "UPI"));
    t("too far apart in time: untouched", !UpiStore.upgradeMode(dp, false, 249.0, now + 6 * 60_000, "UPI"));
    t("'OTHER' never overwrites", !UpiStore.upgradeMode(dp, false, 249.0, now + 20_000, "OTHER"));
    t("notification says UPI -> waiting payment becomes UPI", UpiStore.upgradeMode(dp, false, 249.0, now + 20_000, "UPI") && "UPI".equals(modeOf(dp, A, "sms-1")));
    t("a known method is never changed again", !UpiStore.upgradeMode(dp, false, 249.0, now + 30_000, "DEBIT_CARD") && "UPI".equals(modeOf(dp, A, "sms-1")));
    t("money in upgrades too", UpiStore.upgradeMode(dp, true, 500.0, now - 60_000, "UPI") && "UPI".equals(modeOf(dp, A, "sms-2")));

    System.out.println(fail == 0 ? "ALL " + checks + " PHONE SIMULATION CHECKS PASSED" : fail + " FAILED");
    System.exit(fail == 0 ? 0 : 1);
  }
  static String modeOf(Context c, String who, String id) {
    JSONArray l = UpiStore.list(c, who);
    for (int i = 0; i < l.length(); i++) { JSONObject o = l.optJSONObject(i); if (o != null && id.equals(o.optString("id"))) return o.optString("mode"); }
    return null;
  }
  static JSONArray stripIds(Context c, String who) { return UpiStore.list(c, who); }
  static boolean sinceKept(Context c, String who) {
    long s = UpiStore.pinSince(c);
    return s > 0 && "ok".equals(UpiStore.claimPin(c, who, "Office phone 2", SRV)) && UpiStore.pinSince(c) == s && "Office phone 2".equals(UpiStore.pinName(c));
  }
}
