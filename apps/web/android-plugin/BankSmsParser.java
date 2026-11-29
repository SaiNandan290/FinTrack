package app.fintrack.mobile;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java parser for Indian bank debit SMS (no Android imports, unit-testable on a laptop).
 * Output is deliberately minimal: amount, a scrubbed receiver name, and the RRN (used ONLY to derive a de-duplication id
 * and never stored or sent). Account digits and the remaining balance are never extracted.
 */
public final class BankSmsParser {
    public static final class Parsed {
        public final double amount;
        public final String receiver; // may be null
        public final String rrn;      // may be null
        Parsed(double amount, String receiver, String rrn) { this.amount = amount; this.receiver = receiver; this.rrn = rrn; }
    }

    /** Transactional sender IDs look like "VM-HDFCBK", "AX-ICICIB-S" or "HDFCBK": upper-case letters/digits, at least one letter. */
    private static final Pattern SENDER = Pattern.compile("^(?:[A-Z]{2}-)?(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{3,10}(?:-[A-Z])?$");
    private static final Pattern DEBIT = Pattern.compile("\\b(debited|debit|sent|paid|spent|withdrawn|trf to|transferred to|transfer to|purchase)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern REJECT = Pattern.compile("\\b(otp|one[- ]time|received|refund(?:ed)?|reversed|reversal|failed|declined|unsuccessful|requested|collect request|pending|will be credited|cashback)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern AMOUNT_CUR = Pattern.compile("(?:rs\\.?|inr|₹)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)", Pattern.CASE_INSENSITIVE);
    private static final Pattern AMOUNT_VERB = Pattern.compile("\\b(?:debited|debit|sent|paid|spent|withdrawn)\\s+(?:by|of|for|with)?\\s*(?:rs\\.?|inr|₹)?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)", Pattern.CASE_INSENSITIVE);
    private static final Pattern RRN1 = Pattern.compile("(?:rrn|upi\\s*ref(?:\\s*(?:no|number))?|ref(?:erence)?\\s*(?:no|number)?|refno|utr|upi)\\s*[.:#\\-]*\\s*(\\d{9,14})", Pattern.CASE_INSENSITIVE);
    private static final Pattern RRN2 = Pattern.compile("/(\\d{12})(?:/|\\b)");
    private static final Pattern RRN3 = Pattern.compile("\\b(\\d{12})\\b");

    private static final String NAME = "[A-Za-z][A-Za-z0-9 .&'\\-]{1,40}?";
    private static final Pattern R_VPA_NAME = Pattern.compile("\\S+@[\\w\\-]+\\s*\\((" + NAME + ")\\)", Pattern.CASE_INSENSITIVE);
    private static final Pattern R_UPI_P2 = Pattern.compile("UPI/P2[AM]/\\d+/(" + NAME + ")(?=\\s+(?:SMS|FRWD|if|not|call)\\b|\\s*[.\\-/]|$)", Pattern.CASE_INSENSITIVE);
    private static final Pattern R_UPI_DASH = Pattern.compile("UPI-\\d{9,14}-(" + NAME + ")(?=\\s*[.,;]|\\s+(?:avl|bal|ref\\w*|not|call)\\b|$)", Pattern.CASE_INSENSITIVE);
    private static final Pattern R_CREDITED = Pattern.compile(";\\s*(" + NAME + ")\\s+credited", Pattern.CASE_INSENSITIVE);
    private static final Pattern R_TO = Pattern.compile("\\b(?:to|trf to|transfer(?:red)? to|paid to|sent to)\\s+(?:VPA\\s+)?(" + NAME + ")"
        + "(?=\\s*\\(|\\s+(?:ref\\w*|on|dt|date|upi|rrn|via|from|using|utr|not|if|call|sms)\\b|\\s*[.,;]|\\s+\\d{1,2}[-/]\\d{1,2}[-/]\\d{2,4}|$)", Pattern.CASE_INSENSITIVE);

    private static final Pattern VPA = Pattern.compile("[\\w.\\-]+@[\\w\\-]+");
    private static final Pattern DIGIT_RUN = Pattern.compile("\\d{4,}");
    private static final Pattern MASK = Pattern.compile("[xX*]{2,}\\s?\\d*");
    private static final Pattern GENERIC = Pattern.compile("^(your|you|a/c|ac|account|acct|bank|upi|self|own|vpa|merchant)\\b.*", Pattern.CASE_INSENSITIVE);

    private BankSmsParser() {}

    public static boolean isBankSender(String address) {
        return address != null && SENDER.matcher(address.trim()).matches();
    }

    public static Parsed parse(String body) {
        if (explain(body).equals("ok") == false) return null;
        String all = body.trim();
        double amount = amountOf(all);
        return new Parsed(amount, receiverOf(all), rrnOf(all));
    }

    /** Short result code only - never any of the text. */
    public static String explain(String body) {
        if (body == null || body.trim().isEmpty()) return "empty";
        String all = body.trim();
        if (REJECT.matcher(all).find()) return "not_debit";
        if (!DEBIT.matcher(all).find()) return "no_debit_word";
        double a = amountOf(all);
        return a > 0 && a <= 100_000_000d ? "ok" : "no_amount";
    }

    private static double amountOf(String all) {
        Matcher m = AMOUNT_CUR.matcher(all);
        while (m.find()) {
            String before = all.substring(Math.max(0, m.start() - 14), m.start()).toLowerCase(Locale.ROOT);
            if (before.contains("bal") || before.contains("avl") || before.contains("available") || before.contains("limit")) continue; // skip the balance
            Double v = num(m.group(1));
            if (v != null) return v;
        }
        Matcher v = AMOUNT_VERB.matcher(all);
        if (v.find()) { Double d = num(v.group(1)); if (d != null) return d; }
        return -1;
    }

    private static Double num(String s) {
        try { return Double.parseDouble(s.replace(",", "")); } catch (NumberFormatException e) { return null; }
    }

    private static String rrnOf(String all) {
        for (Pattern p : new Pattern[] { RRN1, RRN2, RRN3 }) { Matcher m = p.matcher(all); if (m.find()) return m.group(1); }
        return null;
    }

    private static String receiverOf(String all) {
        for (Pattern p : new Pattern[] { R_VPA_NAME, R_UPI_P2, R_UPI_DASH, R_CREDITED, R_TO }) {
            Matcher m = p.matcher(all);
            while (m.find()) { String c = scrub(m.group(1)); if (c != null) return c; }
        }
        return null;
    }

    private static final Pattern BAL = Pattern.compile("((?:avl\\.?|available)?\\s*bal(?:ance)?\\.?\\s*(?:is|:)?\\s*(?:rs\\.?|inr|₹)?\\s*)[0-9][0-9,]*(?:\\.[0-9]+)?", Pattern.CASE_INSENSITIVE);

    /**
     * Copy of the SMS that is safe to share when asking for parser help: balance -> 0000, every number of 4+ digits
     * (account digits, RRN, phone, dates like 20241012) -> X, the receiver name -> NAME. The debit amount stays.
     */
    public static String maskForSharing(String body) {
        if (body == null) return "";
        String t = BAL.matcher(body).replaceAll("$1 0000");
        Parsed p = parse(body);
        if (p != null && p.receiver != null) t = Pattern.compile(Pattern.quote(p.receiver), Pattern.CASE_INSENSITIVE).matcher(t).replaceAll("NAME");
        Matcher m = Pattern.compile("\\d{4,}").matcher(t);
        StringBuffer out = new StringBuffer();
        while (m.find()) m.appendReplacement(out, "X".repeat(m.group().length()));
        m.appendTail(out);
        return out.toString();
    }

    static String scrub(String s) {
        if (s == null) return null;
        String t = VPA.matcher(s).replaceAll(" ");
        t = MASK.matcher(t).replaceAll(" ");
        t = DIGIT_RUN.matcher(t).replaceAll(" ");
        t = t.replaceAll("[^A-Za-z0-9&'.\\- ]", " ").replaceAll("\\s+", " ").trim();
        if (t.length() > 40) t = t.substring(0, 40).trim();
        if (!t.matches(".*[A-Za-z]{2,}.*") || GENERIC.matcher(t).matches()) return null;
        if (t.equals(t.toUpperCase(Locale.ROOT))) { // RAHUL KUMAR -> Rahul Kumar
            StringBuilder b = new StringBuilder();
            for (String w : t.toLowerCase(Locale.ROOT).split(" ")) if (!w.isEmpty()) b.append(b.length() == 0 ? "" : " ").append(Character.toUpperCase(w.charAt(0))).append(w.substring(1));
            t = b.toString();
        }
        return t;
    }
}
