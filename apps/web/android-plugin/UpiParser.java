package app.fintrack.mobile;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java (no Android imports) parser so it can be unit-tested on a laptop.
 * Input: notification title + text. Output: ONLY amount and a scrubbed merchant name - or null when the
 * notification is not an outgoing UPI/bank debit. Nothing else from the notification is ever kept.
 */
public final class UpiParser {
    public static final class Parsed {
        public final double amount;
        public final String merchant; // may be null
        Parsed(double amount, String merchant) { this.amount = amount; this.merchant = merchant; }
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
    private static final Pattern VPA = Pattern.compile("[\\w.\\-]+@[\\w\\-]+");
    private static final Pattern DIGIT_RUN = Pattern.compile("\\d{4,}");
    private static final Pattern MASK = Pattern.compile("[xX*]{2,}\\s?\\d*");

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
        return new Parsed(amount, merchant);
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
