package app.fintrack.mobile;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java parser for Indian bank alert SMS - money out (debits) and money in (credits) - with no Android imports, so it
 * is unit-testable on a laptop. Output is deliberately minimal: amount, direction, a scrubbed name of the other party
 * (receiver or payer), an optional credit type (refund / salary / interest / cashback) and the RRN (used ONLY to derive
 * a de-duplication id and never stored or sent). Account digits and the remaining balance are never extracted.
 */
public final class BankSmsParser {
    public static final class Parsed {
        public final double amount;
        public final String receiver; // the other party: who was paid (debit) or who paid you (credit); may be null
        public final String rrn;      // may be null
        public final boolean credit;  // true = money came IN to your account
        public final String hint;     // credits only: "refund" | "salary" | "interest" | "cashback" | null
        Parsed(double amount, String receiver, String rrn) { this(amount, receiver, rrn, false, null); }
        Parsed(double amount, String receiver, String rrn, boolean credit, String hint) {
            this.amount = amount; this.receiver = receiver; this.rrn = rrn; this.credit = credit; this.hint = hint;
        }
    }

    /** Transactional sender IDs look like "VM-HDFCBK", "AX-ICICIB-S" or "HDFCBK": upper-case letters/digits, at least one letter. */
    private static final Pattern SENDER = Pattern.compile("^(?:[A-Z]{2}-)?(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{3,10}(?:-[A-Z])?$");
    private static final Pattern DEBIT = Pattern.compile("\\b(debited|debit|sent|paid|spent|withdrawn|trf to|transferred to|transfer to|purchase)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern REJECT = Pattern.compile("\\b(otp|one[- ]time|received|refund(?:ed)?|reversed|reversal|failed|declined|unsuccessful|requested|collect request|pending|will be credited|cashback"
        + "|(?:transferred|credited|deposited|added|received)\\s+(?:to|into|in)\\s+your)\\b", Pattern.CASE_INSENSITIVE);
    /** Words that say money LEFT the account. Messages that only say "transferred to" / "trf to" are unclear. */
    private static final Pattern STRONG_DEBIT = Pattern.compile("\\b(debited|debit|spent|withdrawn|paid|sent|purchase)\\b", Pattern.CASE_INSENSITIVE);
    /** A masked account or card number ("A/c XX1234", "Acct **123", "Card x1234", "A/c ending 1234") - present in real bank alerts, absent in shop promos. */
    private static final Pattern MASKED_ACCOUNT = Pattern.compile("\\b(?:a/c|ac|acct|account|card)\\.?\\s*(?:no\\.?|number)?\\s*[:.\\-]?\\s*(?:(?:ending|ending with|ending in)\\s*\\d{3,6}|[xX*]+\\s?\\d{2,6})", Pattern.CASE_INSENSITIVE);
    // ---- money IN. Only wording that says YOUR account received money counts ("credited to your A/c", "A/c XX1234 is
    // credited", "Received Rs 500 in your a/c"). "<payee> credited" inside a debit alert is about the other person.
    private static final Pattern CREDIT_YOU = Pattern.compile("\\b(?:"
        + "credited\\s+(?:to|in|into)\\s+(?:your\\s+)?(?:[A-Za-z]+\\s+){0,3}?(?:a/c|ac|acct|account)\\b"
        + "|(?:a/c|ac|acct|account)\\.?\\s*(?:no\\.?\\s*)?[xX*]*\\s?\\d{0,6}[\\s\\-]*(?:is\\s+|has\\s+been\\s+|was\\s+|got\\s+)?credited"
        + "|received\\s+(?:a\\s+)?(?:payment\\s+of\\s+)?(?:rs\\.?|inr|₹)"
        + "|money\\s+received|credit\\s+alert"
        + "|(?:credited|deposited|added|received|transferred|refunded|reversed)\\s+(?:to|into|in)\\s+your"
        + "|credited\\s+with)", Pattern.CASE_INSENSITIVE);
    /** Words that mean money LEFT your account. If present, the message is handled as a debit, never as a credit. */
    private static final Pattern MONEY_OUT = Pattern.compile("\\b(?:debited|withdrawn|spent|debit(?!\\s+card))\\b", Pattern.CASE_INSENSITIVE);
    /** Never income: OTPs, failed/pending/requested payments, offers ("pre-approved loan can be credited") and promises. */
    private static final Pattern CREDIT_REJECT = Pattern.compile("\\b(?:otp|one[- ]time|failed|declined|unsuccessful|requested|request|collect"
        + "|pending|(?:will|can|may|could|shall)\\s+(?:be\\s+)?(?:credited|added|refunded|reversed|get)|eligible|pre-?approved|apply|offer|win|won|lottery|kyc)\\b",
        Pattern.CASE_INSENSITIVE);
    /** Money "credited" to a credit card is a card bill payment or card refund, not income. */
    private static final Pattern CARD_CREDIT = Pattern.compile("\\bcredit\\s*card\\b|\\bcard\\s*(?:no\\.?\\s*)?(?:ending\\s*)?[xX*]+\\s?\\d{2,6}", Pattern.CASE_INSENSITIVE);
    private static final Pattern HINT_REFUND = Pattern.compile("\\b(?:refund(?:ed)?|reversal|reversed|chargeback)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern HINT_CASHBACK = Pattern.compile("\\bcash\\s?back\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern HINT_SALARY = Pattern.compile("\\b(?:salary|sal|payroll|wages?)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern HINT_INTEREST = Pattern.compile("\\b(?:interest|int\\.?\\s*(?:pd|paid|cr|credited))\\b", Pattern.CASE_INSENSITIVE);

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

    /** Who paid you: "from RAHUL KUMAR", "by Priya S", "transfer from ACME LTD" - never "by A/c linked to VPA ..." or "by NEFT". */
    private static final Pattern R_FROM = Pattern.compile("\\b(?:from|by|transfer from|received from|sent by)\\s+(?:VPA\\s+)?"
        + "(?!(?:a/c|ac|acct|account|card|upi|vpa|rs|inr|your|you|neft|imps|rtgs|ref|cash|mobile|mob|the|bank)\\b)(" + NAME + ")"
        + "(?=\\s*\\(|\\s+-\\s+|\\s+(?:ref\\w*|on|dt|date|upi|rrn|via|from|using|utr|not|if|call|sms|in|to|is|has|for|at|info|avl|bal)\\b|\\s*[.,;:]|\\s+\\d{1,2}[-/]\\d{1,2}[-/]\\d{2,4}|$)",
        Pattern.CASE_INSENSITIVE);

    private static final Pattern VPA = Pattern.compile("[\\w.\\-]+@[\\w\\-]+");
    private static final Pattern DIGIT_RUN = Pattern.compile("\\d{4,}");
    private static final Pattern MASK = Pattern.compile("[xX*]{2,}\\s?\\d*");
    private static final Pattern GENERIC = Pattern.compile("^(your|you|a/c|ac|account|acct|bank|upi|self|own|vpa|merchant)\\b.*", Pattern.CASE_INSENSITIVE);

    private BankSmsParser() {}

    /** Alphanumeric business sender (any company), as opposed to a phone number. */
    public static boolean isBankSender(String address) {
        return address != null && SENDER.matcher(address.trim()).matches();
    }

    /** "JD-IDFCFB-S" -> "IDFCFB": drops the operator/circle prefix and the TRAI category suffix (-S/-T/-P/-G). */
    public static String senderCode(String address) {
        if (address == null) return "";
        String a = address.trim().toUpperCase(Locale.ROOT);
        a = a.replaceFirst("^[A-Z]{2}-", "").replaceFirst("-[A-Z]$", "");
        return a;
    }

    /** "-P" = promotional route: never a transaction alert. */
    public static boolean isPromotional(String address) {
        return address != null && address.trim().toUpperCase(Locale.ROOT).endsWith("-P");
    }

    /** True if the sender code is a registered header of an Indian bank / payments bank (built-in list). */
    public static boolean isKnownBank(String address) {
        return BankHeaders.CODES.contains(senderCode(address));
    }

    /** Structure of a real bank debit alert: a masked account/card number plus a debit word. */
    public static boolean looksLikeBankDebit(String body) {
        return body != null && MASKED_ACCOUNT.matcher(body).find() && DEBIT.matcher(body).find();
    }

    /** null = clear debit; "unclear_wording" = only "transferred to"-style wording, which banks also use for money in. */
    public static String reviewReason(String body) {
        return body != null && STRONG_DEBIT.matcher(body).find() ? null : "unclear_wording";
    }

    /** Real bank alert structure for an unlisted business sender: masked account/card number + debit or credit wording. */
    public static boolean looksLikeBankAlert(String body) {
        return body != null && MASKED_ACCOUNT.matcher(body).find() && (DEBIT.matcher(body).find() || CREDIT_YOU.matcher(body).find());
    }

    /** A masked account/card number is present (all real credit alerts have one). */
    public static boolean hasMaskedAccount(String body) {
        return body != null && MASKED_ACCOUNT.matcher(body).find();
    }

    /** True when the message says money came INTO your account and nothing says money left it. */
    static boolean isCreditWording(String all) {
        return CREDIT_YOU.matcher(all).find() && !MONEY_OUT.matcher(all).find();
    }

    /** Money in or money out. Credits are recognised first only when the wording is unambiguous; otherwise debit rules apply unchanged. */
    public static Parsed parseAny(String body) {
        if (body == null) return null;
        return isCreditWording(body.trim()) ? parseCredit(body) : parse(body);
    }

    /** Money in to your account, or null. */
    public static Parsed parseCredit(String body) {
        if (!"ok".equals(explainCredit(body))) return null;
        String all = body.trim();
        return new Parsed(amountOf(all), payerOf(all), rrnOf(all), true, creditHint(all));
    }

    /** Short result code for a credit: ok | not_credit | rejected | card_credit | no_amount | empty. Never any text. */
    public static String explainCredit(String body) {
        if (body == null || body.trim().isEmpty()) return "empty";
        String all = body.trim();
        if (!isCreditWording(all)) return "not_credit";
        if (CREDIT_REJECT.matcher(all).find()) return "not_debit"; // OTP, failed, request, offer...
        if (CARD_CREDIT.matcher(all).find()) return "card_credit";
        double a = amountOf(all);
        return a > 0 && a <= 100_000_000d ? "ok" : "no_amount";
    }

    /** Result code for any alert: "ok" (money out), "ok_in" (money in) or why it was ignored. */
    public static String explainAny(String body) {
        if (body != null && isCreditWording(body.trim())) {
            String c = explainCredit(body);
            return "ok".equals(c) ? "ok_in" : c;
        }
        return explain(body);
    }

    /** refund | cashback | salary | interest | null - only a label for the category; no text leaves the phone. */
    public static String creditHint(String all) {
        if (all == null) return null;
        if (HINT_REFUND.matcher(all).find()) return "refund";
        if (HINT_CASHBACK.matcher(all).find()) return "cashback";
        if (HINT_SALARY.matcher(all).find()) return "salary";
        if (HINT_INTEREST.matcher(all).find()) return "interest";
        return null;
    }

    private static String payerOf(String all) {
        for (Pattern p : new Pattern[] { R_VPA_NAME, R_UPI_P2, R_UPI_DASH, R_FROM }) {
            Matcher m = p.matcher(all);
            while (m.find()) { String c = scrub(m.group(1)); if (c != null) return c; }
        }
        return null;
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
    private static final Pattern NUMBER = Pattern.compile("\\d[\\d,.]*\\d|\\d");
    private static final java.util.Set<String> NAME_STOP = new java.util.HashSet<>(java.util.Arrays.asList(
        "on", "ref", "a", "upi", "avl", "bal", "info", "not", "if", "call", "sms", "dt", "date", "via", "using", "bank",
        "ac", "acct", "account", "card", "for", "at", "is", "has", "and", "rrn", "utr", "vpa", "your", "frwd"));
    /** A capitalised name after to/by/from/... ("to Rahul Kumar", "by PRIYA SHARMA"), but not "to A/c" or "from HDFC Bank". */
    private static final Pattern NAME_AFTER = Pattern.compile(
        "(?i:\\b(?:to|by|from|towards|favou?ring|credited to|paid to|sent to)\\s+)"
        + "(?!(?i:a/c|ac\\b|acct|account|card|upi|vpa|rs\\b|inr|your|you\\b|bank|ref|on\\b))"
        + "([A-Z][A-Za-z.&'\\-]*(?:\\s+[A-Z][A-Za-z.&'\\-]*){0,3})");

    /**
     * Copy of the SMS that is safe to share when asking for parser help. Kept: the debit amount and the wording.
     * Hidden: every other number (balance, limits, account digits, RRN, phone numbers, dates) -> X,
     * UPI IDs / e-mail addresses -> VPA, the receiver and other capitalised names after to/by/from -> NAME.
     */
    public static String maskForSharing(String body) {
        if (body == null) return "";
        String t = BAL.matcher(body).replaceAll("$1 0000");
        t = VPA.matcher(t).replaceAll("VPA");
        Parsed p = parseAny(body);
        if (p != null && p.receiver != null) t = Pattern.compile(Pattern.quote(p.receiver), Pattern.CASE_INSENSITIVE).matcher(t).replaceAll("NAME");
        Matcher nm = NAME_AFTER.matcher(t);
        StringBuffer nb = new StringBuffer();
        while (nm.find()) {
            String name = nm.group(1);
            String lead = nm.group().substring(0, nm.group().length() - name.length());
            String[] w = name.split("\\s+");
            int n = 0;
            while (n < w.length && !NAME_STOP.contains(w[n].toLowerCase(Locale.ROOT).replaceAll("[^a-z]", ""))) n++;
            boolean bankName = n < w.length && w[n].equalsIgnoreCase("bank");
            StringBuilder rep = new StringBuilder(lead);
            if (n == 0 || bankName || (n == 1 && (w[0].equals("NAME") || w[0].equals("VPA")))) rep.append(name);
            else { rep.append("NAME"); for (int i = n; i < w.length; i++) rep.append(' ').append(w[i]); }
            nm.appendReplacement(nb, Matcher.quoteReplacement(rep.toString()));
        }
        nm.appendTail(nb);
        t = nb.toString();
        // keep only the first debit amount (the one the parser uses); every other number is masked
        int keepStart = -1;
        Matcher am = AMOUNT_CUR.matcher(t);
        while (am.find()) {
            String before = t.substring(Math.max(0, am.start() - 14), am.start()).toLowerCase(Locale.ROOT);
            if (before.contains("bal") || before.contains("avl") || before.contains("available") || before.contains("limit") || before.contains("lmt")) continue;
            keepStart = am.start(1); break;
        }
        Matcher m = NUMBER.matcher(t);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String g = m.group();
            m.appendReplacement(out, Matcher.quoteReplacement(m.start() == keepStart ? g : g.replaceAll("\\d", "X")));
        }
        m.appendTail(out);
        return out.toString();
    }

    /** "Zepto" vs "ZEPTO MARKETPLACE PVT LTD" agree; an unknown name agrees with anything. */
    public static boolean namesAgree(String a, String b) {
        if (a == null || b == null || a.isEmpty() || b.isEmpty()) return true;
        String x = a.toLowerCase(Locale.ROOT), y = b.toLowerCase(Locale.ROOT);
        String[] px = x.split("[^a-z0-9]+"), py = y.split("[^a-z0-9]+");
        String fx = px.length > 0 ? px[0] : "", fy = py.length > 0 ? py[0] : "";
        return (!fx.isEmpty() && y.contains(fx)) || (!fy.isEmpty() && x.contains(fy));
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
