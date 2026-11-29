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
}
