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
    System.out.println(fail == 0 ? "ALL PARSER TESTS PASSED" : fail + " FAILED");
  }
}



