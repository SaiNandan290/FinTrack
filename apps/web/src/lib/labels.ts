// Shared wording for the phone capture log (admin) and the decisions list (users).
export const RESULT_LABEL: Record<string, string> = {
  captured: "Captured - waiting to upload",
  not_debit: "Ignored: looks like money received, a refund or a failed payment",
  no_debit_word: "Ignored: no 'paid / debited / sent' wording",
  no_amount: "Ignored: no ₹ amount found",
  bad_amount: "Ignored: amount could not be read",
  empty: "Ignored: empty notification",
  not_bank_sender: "Ignored: this sender is not on the built-in bank list and the message doesn't look like a bank alert (no masked account number). If it IS your bank, tap \"Always trust this sender\"",
  duplicate: "Skipped: the same payment was already captured from the other source (payment-app notification / bank SMS)",
  captured_review_new_sender: "Captured for review: first payment from this SMS sender. Confirm it in Transactions, and tap \"Always trust this sender\" if it is your bank",
  captured_review_unclear_wording: "Captured for review: the message wording could also mean money received",
  captured_review_possible_duplicate: "Captured for review: same amount and time as another capture, but a different payee name",
  unlisted_app: "Not read: the app named above (the one that showed this notification - NOT who you paid) is not on your allowed list. Allow it only if it is the UPI/bank app you pay FROM. Shop and delivery apps (Zepto, Swiggy, Amazon...) only show order updates, so leave those out",
};
export const METRIC_LABEL: Record<string, string> = { accuracy: "Correct answers", hallucination_rate: "Invented numbers", groundedness: "Backed by your data", relevance: "On topic", refusal_accuracy: "Declined off-topic", median_latency_ms: "Median speed (ms)" };
