class T {
  static int fail = 0;
  static void eq(String name, UpiParser.Parsed p, Double amt, String m) {
    boolean ok = (amt == null) ? p == null : (p != null && Math.abs(p.amount - amt) < 1e-9 && java.util.Objects.equals(p.merchant, m));
    if (!ok) { fail++; System.out.println("FAIL " + name + " -> " + (p == null ? "null" : p.amount + " / " + p.merchant)); }
  }
  static void chk(String n, String got, String want) { if (!want.equals(got)) { fail++; System.out.println("FAIL " + n + " -> " + got); } }
  public static void main(String[] a) {
    eq("gpay", UpiParser.parse("Payment successful", "You paid ₹349.00 to Swiggy on 12 Oct"), 349.0, "Swiggy");
    eq("phonepe", UpiParser.parse("Paid ₹1,250", "Paid to BigBasket Ref 483920193812"), 1250.0, "BigBasket");
    eq("bank", UpiParser.parse("HDFC Bank", "Rs.500.00 debited from a/c XX1234 on 12-10-24 to VPA rahul@okhdfc (UPI Ref 4839201938)"), 500.0, null);
    eq("credit", UpiParser.parse("Money received", "You received ₹500 from Rahul"), null, null);
    eq("refund", UpiParser.parse("Refund", "₹200 refunded to your account"), null, null);
    eq("failed", UpiParser.parse("Payment failed", "Payment of ₹99 to Zomato failed"), null, null);
    eq("otp", UpiParser.parse("OTP", "Your OTP is 483920. Rs 100 payment"), null, null);
    eq("phone-in-name", UpiParser.parse("Paid", "You paid Rs 80 to 9876543210 via UPI"), 80.0, null);
    eq("paytm", UpiParser.parse("Paytm", "Sent ₹60.5 to Chai Point from Paytm Bank"), 60.5, "Chai Point");
    eq("emulator-test", UpiParser.parse("Payment successful", "You paid Rs 349 to Swiggy on 12 Oct"), 349.0, "Swiggy");
    eq("emulator-decimals", UpiParser.parse("Payment successful", "You paid Rs 1250.50 to BigBasket"), 1250.5, "BigBasket");
    eq("emulator-ampersand", UpiParser.parse("Payment successful", "You paid Rs 90 to Tea & Snacks Corner"), 90.0, "Tea & Snacks Corner");
    chk("explain-ok", UpiParser.explain("Payment successful", "You paid Rs 349 to Swiggy"), "ok");
    chk("explain-received", UpiParser.explain("Money received", "You received Rs 500"), "not_debit");
    chk("explain-no-word", UpiParser.explain("Offer", "Get Rs 50 off today"), "no_debit_word");
    chk("explain-no-amount", UpiParser.explain("Payment", "You paid Swiggy"), "no_amount");
    chk("explain-empty", UpiParser.explain(null, null), "empty");
    if (!UpiParser.mentionsAmount("x", "Rs 20 off") || UpiParser.mentionsAmount("hi", "hello")) { fail++; System.out.println("FAIL mentionsAmount"); }
    eq("p2p-name-before-amount", UpiParser.parse("Payment successful", "You paid Rahul Kumar ₹500"), 500.0, "Rahul Kumar");
    eq("p2p-to-then-amount", UpiParser.parse("Paid", "Paid to Rahul Kumar ₹500"), 500.0, "Rahul Kumar");
    eq("p2p-sent", UpiParser.parse("Sent", "Sent Rs 250 to Priya S"), 250.0, "Priya S");
    eq("amount-first", UpiParser.parse("Paid", "₹120 paid to Chai Point"), 120.0, "Chai Point");
    eq("vpa-only", UpiParser.parse("Paid", "Paid ₹80 to 9876543210@ybl"), 80.0, null);
    eq("bank-to-person", UpiParser.parse("Bank", "Rs 1,500.00 debited from A/c XX1234 to Rahul K on 12-10"), 1500.0, "Rahul K");
    smsTests();
    System.out.println(fail == 0 ? "ALL PARSER TESTS PASSED" : fail + " FAILED");
  }

  static void sms(String name, String body, Double amt, String receiver, String rrn) {
    BankSmsParser.Parsed p = BankSmsParser.parse(body);
    boolean ok = amt == null ? p == null
      : p != null && Math.abs(p.amount - amt) < 1e-9 && java.util.Objects.equals(p.receiver, receiver) && java.util.Objects.equals(p.rrn, rrn);
    if (!ok) { fail++; System.out.println("FAIL sms " + name + " -> " + (p == null ? "null" : p.amount + " / " + p.receiver + " / " + p.rrn)); }
  }
  static void smsTests() {
    sms("hdfc", "Sent Rs.500.00 From HDFC Bank A/c *1234 To RAHUL KUMAR On 12/10/24 Ref 428112345678 Not You? Call 18002586161", 500.0, "Rahul Kumar", "428112345678");
    sms("sbi", "Dear UPI user A/C X1234 debited by 250.0 on date 12Oct24 trf to Priya Sharma Refno 428112345679. If not u? call 1800111109. -SBI", 250.0, "Priya Sharma", "428112345679");
    sms("icici", "ICICI Bank Acct XX123 debited for Rs 120.00 on 12-Oct-24; CHAI POINT credited. UPI:428112345680. Call 18002662 for dispute.", 120.0, "Chai Point", "428112345680");
    sms("axis", "Debit INR 90.00 A/c no. XX1234 12-10-24 14:22:11 UPI/P2A/428112345681/Rahul K SMS FRWD to 18004195959 if not by you. -Axis Bank", 90.0, "Rahul K", "428112345681");
    sms("balance-not-amount", "Rs.500.00 debited from A/c XX1234 to Rahul Kumar. UPI Ref 428112345682. Avl Bal Rs 12,345.67", 500.0, "Rahul Kumar", "428112345682");
    sms("vpa-with-name", "Rs.300.00 debited from a/c **1234 on 12-10-24 to VPA rahul@okhdfc(Rahul Kumar) (UPI Ref No 428112345683)", 300.0, "Rahul Kumar", "428112345683");
    sms("vpa-no-name", "Sent Rs.80.00 From HDFC Bank A/c *1234 To 9876543210@ybl On 12/10/24 Ref 428112345684", 80.0, null, "428112345684");
    sms("rrn-label", "Rs 45 debited from A/c XX1234 to Zepto Marketplace on 12-10-24. RRN 428112345685 Bal Rs 900", 45.0, "Zepto Marketplace", "428112345685");
    sms("credit-ignored", "Rs 500.00 credited to your A/c XX1234 by Rahul Kumar UPI Ref 428112345686", null, null, null);
    sms("received-ignored", "You have received Rs 500 from Rahul Kumar in A/c XX1234", null, null, null);
    sms("otp-ignored", "123456 is your OTP for transaction of Rs 500 at Amazon. Do not share.", null, null, null);
    sms("failed-ignored", "Your UPI transaction of Rs 500 to Rahul failed. Amount debited will be reversed in 3 days", null, null, null);
    sms("promo-ignored", "Get 5% cashback on spends above Rs 500 this weekend!", null, null, null);
    // IDFC-style layouts written from memory / for robustness - NOT verified against real IDFC FIRST Bank messages
    sms("idfc-1", "Dear Customer, INR 500.00 has been debited from your A/c XX1234 on 12-OCT-24 for UPI txn to RAHUL KUMAR (UPI Ref no 428112345678). Bal INR 12,345.67. -IDFC FIRST Bank", 500.0, "Rahul Kumar", "428112345678");
    sms("idfc-2", "Your A/c XX1234 has been debited by INR 120.00 on 12-OCT-24 towards UPI payment to Chai Point. UPI Ref 428112345679. Avl Bal INR 900.00", 120.0, "Chai Point", "428112345679");
    sms("idfc-3", "INR 75.00 debited from A/c XX1234 on 12-OCT-24 and credited to rahul@ybl (RAHUL K) UPI Ref 428112345680. Avl Bal INR 800.00", 75.0, "Rahul K", "428112345680");
    sms("idfc-4", "INR 60.00 debited from A/c XX1234. Info: UPI/P2A/428112345681/RAHUL KUMAR/IDFC FIRST B. Avl Bal INR 700.00", 60.0, "Rahul Kumar", "428112345681");
    sms("idfc-5", "INR 200.00 debited from A/c XX1234 on 12-OCT-24. Info: UPI-428112345682-RAHUL KUMAR. Avl Bal INR 800.00", 200.0, "Rahul Kumar", "428112345682");
    String mk = BankSmsParser.maskForSharing("Dear Customer, INR 500.00 has been debited from your A/c XX1234 on 12-OCT-24 for UPI txn to RAHUL KUMAR (UPI Ref no 428112345678). Bal INR 12,345.67. -IDFC FIRST Bank");
    if (mk.contains("428112345678") || mk.contains("12,345.67") || mk.toUpperCase().contains("RAHUL") || !mk.contains("500.00") || !mk.contains("NAME") || mk.contains("1234 ")) { fail++; System.out.println("FAIL mask -> " + mk); }
    String why = BankSmsParser.explain("123456 is your OTP"); if (!why.equals("not_debit")) { fail++; System.out.println("FAIL explain otp " + why); }
    String[] good = { "VM-HDFCBK", "HDFCBK", "AX-ICICIB-S", "JD-SBIUPI-T", "BP-AXISBK" };
    String[] bad = { "+919876543210", "9876543210", "Mom", "Rahul", "", null, "HDFC Bank", "56767" };
    for (String g : good) if (!BankSmsParser.isBankSender(g)) { fail++; System.out.println("FAIL sender should pass: " + g); }
    for (String b : bad) if (BankSmsParser.isBankSender(b)) { fail++; System.out.println("FAIL sender should be rejected: " + b); }
    securityTests();
    creditTests();
    modeTests();
    linkTests();
    pinTests();
  }

  static void t(String name, boolean cond) { if (!cond) { fail++; System.out.println("FAIL " + name); } }
  static void securityTests() {
    // sender codes: operator prefix and TRAI suffix removed; built-in bank list; promotional route never counts
    chk("code", BankSmsParser.senderCode("JD-IDFCFB-S"), "IDFCFB");
    chk("code2", BankSmsParser.senderCode("vm-hdfcbk"), "HDFCBK");
    t("idfc known", BankSmsParser.isKnownBank("JD-IDFCFB-S") && BankSmsParser.isKnownBank("AX-IDFCFB") && BankSmsParser.isKnownBank("IDFCFB"));
    t("major banks known", BankSmsParser.isKnownBank("VM-HDFCBK") && BankSmsParser.isKnownBank("AD-ICICIB-T") && BankSmsParser.isKnownBank("BP-AXISBK") && BankSmsParser.isKnownBank("JD-SBIUPI"));
    for (String shop : new String[] { "VM-SWIGGY", "AD-AMAZON", "JIOINF", "BZ-FKRTIN", "VK-SPOOF1" })
      t("not a bank: " + shop, !BankSmsParser.isKnownBank(shop));
    t("promotional", BankSmsParser.isPromotional("VM-HDFCBK-P") && !BankSmsParser.isPromotional("VM-HDFCBK-S"));
    // structure of a real bank alert vs. shop promos
    t("promo is not bank-like", !BankSmsParser.looksLikeBankDebit("Rs 199 paid via Swiggy Money for order 4123. Enjoy your meal!"));
    t("alert is bank-like", BankSmsParser.looksLikeBankDebit("Rs.500.00 debited from A/c XX1234 to Rahul Kumar. UPI Ref 428112345682"));
    t("card alert is bank-like", BankSmsParser.looksLikeBankDebit("Rs 899 spent on Card x4321 at AMAZON on 12-10-24"));
    t("ending-with is bank-like", BankSmsParser.looksLikeBankDebit("INR 250 debited from account ending 1234 towards UPI"));
    // money IN worded as "transferred to your A/c" is not a spend
    sms("credit-transferred-to-your", "Rs.5,000 transferred to your A/c XX1234 from RAHUL. Avl Bal Rs 20,000", null, null, null);
    sms("credit-deposited", "INR 900 deposited in your A/c XX1234 by NEFT", null, null, null);
    // unclear wording is captured but flagged for review; clear debits are not
    chk("unclear", String.valueOf(BankSmsParser.reviewReason("INR 300 trf to Priya Sharma from A/c XX1234. Ref 428112345600")), "unclear_wording");
    t("clear", BankSmsParser.reviewReason("Rs.500.00 debited from A/c XX1234 to Rahul Kumar") == null);
    // masked copy hides UPI IDs, unparsed names, phone numbers, limits; keeps the debit amount
    String m1 = BankSmsParser.maskForSharing("Sent Rs.250 from A/c XX1234 to rahul.kumar@okaxis on 12-10-24. Ref 412345678901. Avl Lmt Rs 1,23,456");
    t("mask vpa " + m1, !m1.toLowerCase().contains("rahul") && !m1.contains("okaxis") && m1.contains("250") && !m1.contains("1,23,456") && !m1.contains("12-10-24"));
    String m2 = BankSmsParser.maskForSharing("Your account 501234 got Rs 3,450 credited by PRIYA SHARMA mob 98-765-43210");
    t("mask unparsed name/phone " + m2, !m2.contains("PRIYA") && !m2.contains("SHARMA") && !m2.contains("98-765") && !m2.contains("43210"));
    String m3 = BankSmsParser.maskForSharing("Sent Rs.500.00 From HDFC Bank A/c *1234 To RAHUL KUMAR On 12/10/24 Ref 428112345678");
    t("mask keeps bank name and wording " + m3, m3.contains("From HDFC Bank A/c") && m3.contains("To NAME On") && m3.contains("500.00") && !m3.contains("1234"));
    // the same payment from notification + SMS
    t("names agree", BankSmsParser.namesAgree("Zepto", "ZEPTO MARKETPLACE PVT LTD") && BankSmsParser.namesAgree(null, "X") && BankSmsParser.namesAgree("Rahul Kumar", "RAHUL K"));
    t("names differ", !BankSmsParser.namesAgree("Swiggy", "Rahul Kumar"));
  }

  static void cr(String name, String body, Double amt, String payer, String hint) {
    BankSmsParser.Parsed p = BankSmsParser.parseAny(body);
    boolean ok = amt == null ? (p == null || !p.credit)
      : p != null && p.credit && Math.abs(p.amount - amt) < 1e-9 && java.util.Objects.equals(p.receiver, payer) && java.util.Objects.equals(p.hint, hint);
    if (!ok) { fail++; System.out.println("FAIL credit " + name + " -> " + (p == null ? "null" : (p.credit ? "IN " : "OUT ") + p.amount + " / " + p.receiver + " / " + p.hint)); }
  }
  static void ncr(String name, String title, String text, Double amt, String payer) {
    UpiParser.Parsed p = UpiParser.parseAny(title, text);
    boolean ok = amt == null ? (p == null || !p.credit)
      : p != null && p.credit && Math.abs(p.amount - amt) < 1e-9 && java.util.Objects.equals(p.merchant, payer);
    if (!ok) { fail++; System.out.println("FAIL notif credit " + name + " -> " + (p == null ? "null" : (p.credit ? "IN " : "OUT ") + p.amount + " / " + p.merchant)); }
  }
  static void creditTests() {
    // ---- SMS: money in (layouts modelled on common Indian bank formats)
    cr("hdfc-money-received", "Money Received - INR 500.00 in your HDFC Bank A/c xx1234 on 12-10-24 by A/c linked to VPA rahul@okaxis (UPI Ref No 428112345690).", 500.0, null, null);
    cr("hdfc-credit-alert", "Credit Alert! Rs.750.00 credited to HDFC Bank A/c XX1234 on 12-10-24 from VPA priya@oksbi (UPI 428112345691)", 750.0, null, null);
    cr("sbi", "Dear SBI User, your A/c X1234-credited by Rs.500 on 12Oct24 transfer from Rahul Kumar Ref No 428112345692 -SBI", 500.0, "Rahul Kumar", null);
    cr("icici", "Dear Customer, Acct XX123 is credited with Rs 1,200.00 on 12-Oct-24 from PRIYA SHARMA. UPI:428112345693-ICICI Bank.", 1200.0, "Priya Sharma", null);
    cr("axis", "INR 300.00 credited to A/c no. XX1234 on 12-10-24 at 14:22:11 IST. Info- UPI/P2A/428112345694/RAHUL K/HDFC - Axis Bank", 300.0, "Rahul K", null);
    cr("kotak", "Received Rs.250.00 in your Kotak Bank a/c X1234 from rahul@okaxis on 12-10-24.UPI Ref:428112345695", 250.0, null, null);
    cr("vpa-name", "Rs.90.00 credited to your A/c XX1234 from VPA rahul@okhdfc (Rahul Kumar) UPI Ref 428112345696", 90.0, "Rahul Kumar", null);
    cr("salary", "INR 45,000.00 credited to A/c XX1234 on 01-11-24 by NEFT from ACME TECHNOLOGIES PVT LTD - SALARY NOV. Avl Bal INR 52,000.00", 45000.0, "Acme Technologies Pvt Ltd", "salary");
    cr("refund", "Refund of Rs 349.00 credited to your A/c XX1234 from SWIGGY. Ref 428112345697", 349.0, "Swiggy", "refund");
    cr("reversal", "Rs 500 reversed to your A/c XX1234 for failed UPI txn Ref 428112345698", null, null, null); // "failed" -> not counted
    cr("interest", "Interest of Rs 182.00 credited to your A/c XX1234 for the quarter. Avl Bal Rs 20,182.00", 182.0, null, "interest");
    cr("balance-not-amount", "Rs.5,000 transferred to your A/c XX1234 from RAHUL. Avl Bal Rs 20,000", 5000.0, "Rahul", null);
    cr("deposited", "INR 900 deposited in your A/c XX1234 by NEFT", 900.0, null, null);
    cr("received-in", "You have received Rs 500 from Rahul Kumar in A/c XX1234", 500.0, "Rahul Kumar", null);
    // ---- SMS: must NOT become income
    cr("debit-with-payee-credited", "ICICI Bank Acct XX123 debited for Rs 120.00 on 12-Oct-24; CHAI POINT credited. UPI:428112345680.", null, null, null);
    cr("debit-and-credited-to-vpa", "INR 75.00 debited from A/c XX1234 on 12-OCT-24 and credited to rahul@ybl (RAHUL K) UPI Ref 428112345680.", null, null, null);
    cr("own-transfer-one-sms", "Rs 2,000 debited from A/c XX1234 and credited to your A/c XX5678. Ref 428112345699", null, null, null);
    cr("card-bill-paid", "Payment of Rs 5,000 received towards your Credit Card XX4321. Thank you", null, null, null);
    cr("card-refund", "Refund of Rs 499 credited to your HDFC Bank Credit Card XX4321", null, null, null);
    cr("loan-offer", "Congratulations! A pre-approved loan of Rs 2,00,000 can be credited to your A/c XX1234 instantly. Apply now", null, null, null);
    cr("will-be-credited", "Rs 500 will be credited to your A/c XX1234 within 24 hrs", null, null, null);
    cr("otp", "OTP 482913 to receive Rs 500 in your A/c XX1234. Do not share", null, null, null);
    cr("collect-request", "Rahul has requested Rs 500 from your A/c XX1234 via UPI collect request", null, null, null);
    // debit results are unchanged by the credit rules
    BankSmsParser.Parsed d = BankSmsParser.parseAny("Rs.500.00 debited from A/c XX1234 to Rahul Kumar. UPI Ref 428112345682. Avl Bal Rs 12,345.67");
    t("debit still debit", d != null && !d.credit && d.amount == 500.0 && "Rahul Kumar".equals(d.receiver));
    chk("explainAny debit", BankSmsParser.explainAny("Rs.500.00 debited from A/c XX1234 to Rahul Kumar"), "ok");
    chk("explainAny credit", BankSmsParser.explainAny("Rs 500.00 credited to your A/c XX1234 by Rahul Kumar"), "ok_in");
    chk("explainAny card", BankSmsParser.explainAny("Refund of Rs 499 credited to your HDFC Bank Credit Card XX4321"), "card_credit");
    chk("explainAny offer", BankSmsParser.explainAny("A pre-approved loan of Rs 2,00,000 can be credited to your A/c XX1234"), "not_debit");
    t("credit is bank-like", BankSmsParser.looksLikeBankAlert("Rs 500.00 credited to your A/c XX1234 by Rahul Kumar"));
    t("wallet credit not bank-like", !BankSmsParser.looksLikeBankAlert("Rs 50 cashback credited to your wallet"));
    String mk = BankSmsParser.maskForSharing("Dear Customer, Acct XX123 is credited with Rs 1,200.00 on 12-Oct-24 from PRIYA SHARMA. UPI:428112345693");
    t("mask payer " + mk, !mk.toUpperCase().contains("PRIYA") && mk.contains("1,200.00") && !mk.contains("428112345693"));
    // ---- notifications: money in
    ncr("gpay-received", "Money received", "You received ₹500 from Rahul Kumar", 500.0, "Rahul Kumar");
    ncr("phonepe-received", "Received ₹1,250 from Priya S", "Credited to your bank account", 1250.0, "Priya S");
    ncr("sent-you", "Rahul Kumar", "sent you ₹200", 200.0, "Rahul Kumar");
    ncr("refund", "Refund", "₹200 refunded to your account", 200.0, null);
    // ---- notifications: must NOT become income
    ncr("request", "Payment request", "Rahul requested ₹500 from you", null, null);
    ncr("collect", "Collect request", "Pay ₹500 to Rahul - collect request expires in 10 min", null, null);
    ncr("failed", "Payment failed", "₹500 from Rahul could not be received - failed", null, null);
    ncr("merchant-received", "Payment successful", "You paid ₹349 to Swiggy. Payment received by Swiggy", null, null);
    ncr("wallet-cashback", "Cashback", "Cashback of ₹10 credited to your Paytm wallet", null, null);
    ncr("reward", "You won!", "You received a scratch card worth ₹50", null, null);
    UpiParser.Parsed pd = UpiParser.parseAny("Payment successful", "You paid ₹349.00 to Swiggy on 12 Oct");
    t("notification debit unchanged", pd != null && !pd.credit && pd.amount == 349.0 && "Swiggy".equals(pd.merchant));
    chk("notif explainAny in", UpiParser.explainAny("Money received", "You received ₹500 from Rahul"), "ok_in");
    chk("notif explainAny out", UpiParser.explainAny("Paid", "You paid ₹500 to Rahul"), "ok");
    chk("notif explainAny request", UpiParser.explainAny("Request", "Rahul requested ₹500"), "not_debit");
  }

  static void md(String name, String body, String mode, String receiver, Boolean credit) {
    BankSmsParser.Parsed p = BankSmsParser.parseAny(body);
    boolean ok = p != null && mode.equals(p.mode) && java.util.Objects.equals(p.receiver, receiver) && p.credit == credit;
    if (!ok) { fail++; System.out.println("FAIL mode " + name + " -> " + (p == null ? "null" : p.mode + " / " + p.receiver + " / " + (p.credit ? "IN" : "OUT"))); }
  }
  static void modeTests() {
    md("neft-out", "Rs 5,000.00 debited from A/c XX1234 on 02-12-26 via NEFT to RAHUL KUMAR. Ref N336260123456. Avl Bal Rs 20,000", "NEFT", "Rahul Kumar", false);
    md("imps-out", "INR 2,000.00 debited from your A/c XX1234 for IMPS txn to PRIYA SHARMA on 02-12-26. IMPS Ref No 433612345678", "IMPS", "Priya Sharma", false);
    md("rtgs-out", "Rs.12,000 debited from A/c XX1234 by RTGS to ACME LANDLORD LLP. UTR HDFCR52026120212345", "RTGS", "Acme Landlord Llp", false);
    md("netbanking-biller", "Your A/c XX1234 is debited for Rs.1,499.00 towards BillDesk-AIRTEL on 02-12-26 via NetBanking. Avl Bal Rs 18,501", "NETBANKING", "Airtel", false);
    md("razorpay-biller", "Rs 349 debited from A/c XX1234 towards RAZORPAY SWIGGY on 02-12-26", "OTHER", "Swiggy", false);
    md("nach", "Rs 899 debited from A/c XX1234 for NACH/ECS mandate NETFLIX on 02-12-26", "AUTOPAY", "Netflix", false);
    md("card-shop", "Rs 899 spent on Card x4321 at AMAZON on 12-10-24", "CREDIT_CARD", "Amazon", false);
    md("credit-card", "Rs 2,450.00 spent on HDFC Bank Credit Card XX4321 at ZOMATO on 02-12-26. Avl Lmt Rs 50,000", "CREDIT_CARD", "Zomato", false);
    md("debit-card-pos", "Rs 640.00 debited from A/c XX1234 for POS txn at DMART on 02-12-26", "DEBIT_CARD", "Dmart", false);
    md("atm", "Rs 2,000 withdrawn at ATM from A/c XX1234 on 02-12-26", "ATM", null, false);
    md("upi-out", "Rs.500.00 debited from A/c XX1234 to Rahul Kumar. UPI Ref 428112345682", "UPI", "Rahul Kumar", false);
    md("upi-vpa", "Sent Rs.80.00 From HDFC Bank A/c *1234 To 9876543210@ybl On 12/10/24 Ref 428112345684", "UPI", null, false);
    md("neft-in", "INR 25,000.00 credited to A/c XX1234 on 02-12-26 by NEFT from RAHUL KUMAR. Ref N336260999999", "NEFT", "Rahul Kumar", true);
    md("imps-in", "Rs 3,000 credited to your A/c XX1234 via IMPS from PRIYA S. IMPS Ref 433612349999", "IMPS", "Priya S", true);
    md("upi-in", "Dear Customer, Acct XX123 is credited with Rs 1,200.00 on 12-Oct-24 from PRIYA SHARMA. UPI:428112345693", "UPI", "Priya Sharma", true);
    md("unknown", "Rs 45 debited from A/c XX1234 to Zepto Marketplace on 12-10-24", "OTHER", "Zepto Marketplace", false);
    // UPI alerts that never say "UPI": the 12-digit reference (RRN) gives them away
    md("upi-no-word", "Sent Rs.249.00 From HDFC Bank A/C *1234 To SWIGGY On 13/12/26 Ref 634512345678 Not You? Call 18002586161", "UPI", "Swiggy", false);
    md("upi-no-word-2", "Rs.120.00 debited from A/c XX1234 on 13-12-26 to CHAI POINT. Ref no 634512345679", "UPI", "Chai Point", false);
    md("upi-no-word-in", "Rs 500.00 credited to A/c XX1234 on 13-12-26 from RAHUL KUMAR. Ref 634512345680", "UPI", "Rahul Kumar", true);
    md("short-ref-stays-other", "Rs 349 debited from A/c XX1234 to ACME STORE on 13-12-26. Ref 123456789", "OTHER", "Acme Store", false);
    md("imps-ref-stays-imps", "INR 2,000.00 debited from A/c XX1234 for IMPS txn to PRIYA SHARMA on 13-12-26. Ref 634512345681", "IMPS", "Priya Sharma", false);
    // "towards UPI payment to NAME" still finds the payee after "to"
    md("towards-upi", "Your A/c XX1234 has been debited by INR 120.00 on 12-OCT-24 towards UPI payment to Chai Point. UPI Ref 428112345679", "UPI", "Chai Point", false);
    // notifications: UPI apps default to UPI; a bank app saying NEFT is labelled NEFT
    UpiParser.Parsed n1 = UpiParser.parseAny("Payment successful", "You paid ₹349.00 to Swiggy");
    t("notif upi", n1 != null && "UPI".equals(n1.mode));
    UpiParser.Parsed n2 = UpiParser.parseAny("HDFC Bank", "Rs 5,000 debited from A/c XX1234 via NEFT to Rahul K on 02-12");
    t("notif neft", n2 != null && "NEFT".equals(n2.mode));
  }

  static void linkTests() {
    java.util.List<String> bl = CompareApps.hostsOf("blinkit"), sw = CompareApps.hostsOf("instamart");
    Object[][] cases = {
      {"https://blinkit.com/s/?q=amul%20milk", bl, true}, {"https://blinkit.com/", bl, true}, {"https://blinkit.com", bl, true},
      {"https://www.swiggy.com/instamart/search?query=milk", sw, true},
      {"https://evil.com\\@blinkit.com", bl, false}, {"https://blinkit.com@evil.com/", bl, false}, {"https://blinkit.com.evil.com/", bl, false},
      {"http://blinkit.com/", bl, false}, {"intent://blinkit.com/#Intent;scheme=https;end", bl, false}, {"javascript:alert(1)", bl, false},
      {"https://blinkit.com/s/?q=a b", bl, false}, {"https://blinkit.com/\n", bl, false}, {"HTTPS://blinkit.com/", bl, false},
      {"https://blinkit.comevil.net/", bl, false}, {"https://www.swiggy.com:444/x", sw, false}, {"", bl, false}, {null, bl, false},
      {"https://www.swiggy.com/x", bl, false},
    };
    for (Object[] c : cases) {
      @SuppressWarnings("unchecked") boolean got = CompareApps.allowedLink((String) c[0], (java.util.List<String>) c[1]);
      t("link " + c[0], got == (Boolean) c[2]);
    }
    t("unknown app has no package", CompareApps.packageOf("evilapp") == null && CompareApps.hostsOf("evilapp").isEmpty());
    t("null app", CompareApps.packageOf(null) == null && CompareApps.hostsOf(null).isEmpty());
  }

  static String unesc(String s) {
    s = s.replace("\\s", " ");
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\\\u([0-9A-Fa-f]{4})").matcher(s);
    StringBuilder b = new StringBuilder();
    while (m.find()) m.appendReplacement(b, java.util.regex.Matcher.quoteReplacement(String.valueOf((char) Integer.parseInt(m.group(1), 16))));
    m.appendTail(b);
    return b.toString();
  }

  static void pinTests() {
    // phone names: the same table is run against src/lib/phoneName.ts (npm run test:pin)
    try {
      int n = 0;
      for (String line : java.nio.file.Files.readAllLines(java.nio.file.Paths.get("test/phone-names.tsv"), java.nio.charset.StandardCharsets.UTF_8)) {
        if (line.startsWith("#") || !line.contains("\t")) continue;
        String[] f = line.split("\t", -1);
        String in = unesc(f[0]), want = f[1].equals("-") ? null : unesc(f[1]);
        t("phone name [" + f[0] + "]", java.util.Objects.equals(CapturePin.cleanName(in), want));
        n++;
      }
      t("phone name cases read", n >= 25);
    } catch (java.io.IOException e) { t("phone-names.tsv readable", false); }
    t("null name", CapturePin.cleanName(null) == null);

    String a = "3f9a1c2e-7b4d-4e2a-9c1b-0a1b2c3d4e5f", b = "11111111-2222-4333-8444-555555555555";
    t("account id ok", CapturePin.isAccountId(a));
    for (String bad : new String[] { null, "", "3F9A1C2E-7B4D-4E2A-9C1B-0A1B2C3D4E5F", "3f9a1c2e7b4d4e2a9c1b0a1b2c3d4e5f", "3f9a1c2e-7b4d-4e2a-9c1b-0a1b2c3d4e5f\n",
        "------------------------------------", "a@b.com", "../../etc/passwd" })
      t("account id refused: " + bad, !CapturePin.isAccountId(bad));
    t("server key ok", CapturePin.isServerKey("srvKeyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=") && CapturePin.isServerKey(""));
    t("server key refused", !CapturePin.isServerKey(null) && !CapturePin.isServerKey("short") && !CapturePin.isServerKey("has space aaaaaaaaaaaaaaaaaaaa") && !CapturePin.isServerKey("x".repeat(201)));
    // who may take the pin
    t("free phone: first account takes it", "ok".equals(CapturePin.claim("", a)));
    t("free phone (never set)", "ok".equals(CapturePin.claim(null, a)));
    t("owner renames", "ok".equals(CapturePin.claim(a, a)));
    t("another account cannot take it", "held_by_other".equals(CapturePin.claim(a, b)));
    t("signed-out / bad id cannot take it", "bad_account".equals(CapturePin.claim("", "")) && "bad_account".equals(CapturePin.claim(a, null)));
    // who may change capture settings
    t("owner configures", CapturePin.mayConfigure(a, a));
    t("other account cannot configure", !CapturePin.mayConfigure(a, b) && !CapturePin.mayConfigure(a, ""));
    t("unpinned phone: settings open", CapturePin.mayConfigure("", b));
  }
}
