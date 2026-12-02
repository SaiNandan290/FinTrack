package app.fintrack.mobile;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java (no Android imports) parser so it can be unit-tested on a laptop.
 * Input: notification title + text. Output: ONLY amount, direction (money out / money in), a scrubbed name of the
 * other party and an optional credit type - or null when the notification is neither a payment you made nor money you
 * received. Payment REQUESTS ("Rahul requested ₹500") are never treated as money received. Nothing else is kept.
 */
public final class UpiParser {
    public static final class Parsed {
        public final double amount;
        public final String merchant; // the other party: who you paid, or who paid you; may be null
        public final boolean credit;  // true = money received
        public final String hint;     // credits only: refund | salary | interest | cashback | null
        public final String mode;     // how the money moved (UPI unless the text says NEFT / IMPS / card ...)
        Parsed(double amount, String merchant, boolean credit, String hint, String mode) {
            this.amount = amount; this.merchant = merchant; this.credit = credit; this.hint = hint; this.mode = mode;
        }
    }

    private static final Pattern AMOUNT = Pattern.compile("(?:₹|rs\\.?|inr)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)", Pattern.CASE_INSENSITIVE);
    private static final Pattern DEBIT = Pattern.compile("\\b(paid|debited|sent|payment of|transferred|spent|purchase)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern NOT_DEBIT = Pattern.compile("\\b(received|credited|refund(?:ed)?|requested|request|failed|declined|reversed|cashback|otp|pending|expires?)\\b", Pattern.CASE_INSENSITIVE);
    private static final String END = "(?=\\s+(?:on|via|using|from|ref|upi|successful|successfully|is|for)\\b|\\s*(?:₹|rs\\.?\\s*\\d|inr\\s*\\d)|[.,;]|$)";
    // "paid to Rahul Kumar", "sent Rs 50 to Priya", "debited ... to Chai Point"
    private static final Pattern MERCHANT = Pattern.compile("\\b(?:to|at)\\s+([A-Za-z0-9&'.\\- ]{2,50}?)" + END, Pattern.CASE_INSENSITIVE);
    // "You paid Rahul Kumar ₹500" (name between the verb and the amount)
    private static final Pattern NAME_BEFORE_AMOUNT = Pattern.compile("\\b(?:paid|sent|transferred)\\s+([A-Za-z][A-Za-z0-9&'.\\- ]{1,48}?)\\s*(?:₹|rs\\.?\\s*\\d|inr\\s*\\d)", Pattern.CASE_INSENSITIVE);
    private static final Pattern STOP = Pattern.compile("^(you|your|paid|pay|sent|send|transferred|payment|successful|successfully|upi|bank|debited|amount|money|rs|inr)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern VPA = Pattern.compile("[\\w.\\-]{1,64}@[\\w\\-]{1,64}");
    private static final Pattern DIGIT_RUN = Pattern.compile("\\d{4,}");
    private static final Pattern MASK = Pattern.compile("[xX*]{2,}\\s?\\d*");

    // ---- money received. Explicit wording only; "received by <merchant>" (your payment arrived) is NOT money in.
    private static final Pattern CREDIT = Pattern.compile("\\b(?:you(?:'ve|\\s+have)?\\s+received|received\\s+(?:a\\s+)?(?:payment\\s+of\\s+)?(?:₹|rs\\.?|inr)"
        + "|money\\s+received|(?:payment\\s+)?received\\s+from|sent\\s+you|credited\\s+(?:to|in|into)\\s+your|added\\s+to\\s+your\\s+(?:bank|account|a/c)"
        + "|refund(?:ed)?\\s+(?:of|to|for)|refund\\s+(?:₹|rs|inr)|cash\\s?back\\s+(?:of\\s+)?(?:₹|rs|inr))", Pattern.CASE_INSENSITIVE);
    /** Wording of a payment YOU made. If present, the notification is never read as money received. */
    private static final Pattern OUT = Pattern.compile("\\b(?:you\\s+(?:have\\s+)?paid|paid\\s+(?:to|₹|rs|inr)|debited|spent|purchase|sent\\s+(?:₹|rs|inr|to)|payment\\s+(?:successful|done|completed)\\s+to)",
        Pattern.CASE_INSENSITIVE);
    /** Requests, failed/pending payments, reminders, offers and wallet/reward points are never income. */
    private static final Pattern CREDIT_REJECT = Pattern.compile("\\b(?:request(?:ed|s)?|collect|failed|declined|pending|otp|expires?|reminder|due|approve|pay\\s+now|to\\s+pay"
        + "|will\\s+be|wallet|coins?|points|voucher|scratch|rewards?|gift\\s*card|offer|win|won|lottery|lucky)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern FROM = Pattern.compile("\\bfrom\\s+(?!(?:your|you|a/c|account|bank|upi|vpa)\\b)([A-Za-z0-9&'.\\- ]{2,50}?)"
        + "(?=\\s+(?:credited|received|added|in|into|to|has)\\b|" + END.substring(3), Pattern.CASE_INSENSITIVE);
    private static final Pattern SENT_YOU = Pattern.compile("([A-Za-z][A-Za-z0-9&'.\\- ]{1,48}?)\\s+(?:has\\s+)?sent\\s+you", Pattern.CASE_INSENSITIVE);

    private UpiParser() {}

    public static Parsed parse(String title, String text) {
        String all = ((title == null ? "" : title) + " " + (text == null ? "" : text)).trim();
        if (all.isEmpty() || NOT_DEBIT.matcher(all).find() || !DEBIT.matcher(all).find()) return null;
        Matcher am = AMOUNT.matcher(all);
        if (!am.find()) return null;
        double amount;
        try { amount = Double.parseDouble(am.group(1).replace(",", "")); } catch (NumberFormatException e) { return null; }
        if (!(amount > 0) || amount > 100_000_000d) return null;

        String merchant = null;
        Matcher mm = MERCHANT.matcher(all);
        while (mm.find()) {
            String cand = scrub(mm.group(1));
            if (cand != null) { merchant = cand; break; }
        }
        if (merchant == null) {
            Matcher nb = NAME_BEFORE_AMOUNT.matcher(all);
            if (nb.find()) merchant = scrub(dropLeadingFiller(nb.group(1)));
        }
        return new Parsed(amount, merchant, false, null, BankSmsParser.paymentMode(all, "UPI"));
    }

    /** Money you received, or null. */
    public static Parsed parseCredit(String title, String text) {
        String all = ((title == null ? "" : title) + " " + (text == null ? "" : text)).trim();
        if (!isCredit(all)) return null;
        Matcher am = AMOUNT.matcher(all);
        if (!am.find()) return null;
        double amount;
        try { amount = Double.parseDouble(am.group(1).replace(",", "")); } catch (NumberFormatException e) { return null; }
        if (!(amount > 0) || amount > 100_000_000d) return null;
        String payer = null;
        Matcher fm = FROM.matcher(all);
        while (fm.find()) { String c = scrub(fm.group(1)); if (c != null) { payer = c; break; } }
        if (payer == null) {
            Matcher sm = SENT_YOU.matcher(all);
            if (sm.find()) payer = scrub(dropLeadingFiller(sm.group(1).replaceAll("(?i)^(money received|payment received|received)\\s*", "")));
        }
        return new Parsed(amount, payer, true, BankSmsParser.creditHint(all), BankSmsParser.paymentMode(all, "UPI"));
    }

    /** Payment made (debit) or money received (credit); null for anything else. */
    public static Parsed parseAny(String title, String text) {
        // explicit money-in wording with no "you paid"-style wording is a credit even if it contains "sent" ("Rahul sent you ₹500")
        String all = ((title == null ? "" : title) + " " + (text == null ? "" : text)).trim();
        return isCredit(all) ? parseCredit(title, text) : parse(title, text);
    }

    private static boolean isCredit(String all) {
        return !all.isEmpty() && CREDIT.matcher(all).find() && !OUT.matcher(all).find() && !CREDIT_REJECT.matcher(all).find();
    }

    /** "ok" (paid), "ok_in" (received) or why the notification was ignored. */
    public static String explainAny(String title, String text) {
        Parsed p = parseAny(title, text);
        if (p != null) return p.credit ? "ok_in" : "ok";
        String d = explain(title, text);
        return "ok".equals(d) ? "not_debit" : d;
    }

    /** Why a notification was (not) captured. Returns only a short code - never any of the text. */
    public static String explain(String title, String text) {
        String all = ((title == null ? "" : title) + " " + (text == null ? "" : text)).trim();
        if (all.isEmpty()) return "empty";
        if (NOT_DEBIT.matcher(all).find()) return "not_debit";
        if (!DEBIT.matcher(all).find()) return "no_debit_word";
        if (!AMOUNT.matcher(all).find()) return "no_amount";
        return parse(title, text) == null ? "bad_amount" : "ok";
    }

    /** True if the text contains a rupee amount (used only to flag unlisted payment apps in debug builds). */
    public static boolean mentionsAmount(String title, String text) {
        String all = (title == null ? "" : title) + " " + (text == null ? "" : text);
        return AMOUNT.matcher(all).find();
    }

    /** "You paid Rahul Kumar" -> "Rahul Kumar"; "You paid" -> "". */
    static String dropLeadingFiller(String s) {
        String[] w = s.trim().split("\\s+");
        int i = 0;
        while (i < w.length && STOP.matcher(w[i]).matches()) i++;
        StringBuilder b = new StringBuilder();
        for (; i < w.length; i++) b.append(b.length() == 0 ? "" : " ").append(w[i]);
        return b.toString();
    }

    static String scrub(String s) {
        if (s == null) return null;
        String t = VPA.matcher(s).replaceAll(" ");
        t = MASK.matcher(t).replaceAll(" ");
        t = DIGIT_RUN.matcher(t).replaceAll(" ");
        t = t.replaceAll("[^A-Za-z0-9&'.\\- ]", " ").replaceAll("\\s+", " ").trim();
        if (t.length() > 40) t = t.substring(0, 40).trim();
        String low = t.toLowerCase(Locale.ROOT);
        if (low.matches("(your|a|an|the|bank|account|a/c|upi|ac)") || !t.matches(".*[A-Za-z]{2,}.*")) return null;
        return t;
    }
}
