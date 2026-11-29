package app.fintrack.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Captures bank debit SMS. Privacy and safety rules enforced here:
 *  - does nothing unless the user switched SMS capture on in the app;
 *  - only Android itself can deliver to this receiver (manifest: android:permission="android.permission.BROADCAST_SMS");
 *  - the sender is checked FIRST: phone numbers (contacts, people) and promotional senders ("-P") are dropped without
 *    their text ever being touched;
 *  - payments from the built-in list of bank senders (BankHeaders) or senders the user chose to trust count
 *    immediately. Another business sender counts only if the message has the structure of a bank alert (masked account
 *    number + debit wording) and is then held for one review ("new_sender"); shop promos such as
 *    "Rs 199 paid via <wallet>" are ignored;
 *  - the SMS text is parsed in memory and never stored or logged. Only amount, receiver name and time are queued;
 *    account digits and balance are never extracted; the RRN is only used to build a keyed-hash de-duplication id.
 */
public class SmsReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent == null || !Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        if (!UpiStore.smsEnabled(ctx)) return;
        SmsMessage[] msgs = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (msgs == null || msgs.length == 0 || msgs[0] == null) return;
        String sender = msgs[0].getOriginatingAddress();
        if (!BankSmsParser.isBankSender(sender) || BankSmsParser.isPromotional(sender)) return; // people / promos: untouched
        String code = BankSmsParser.senderCode(sender);
        boolean known = BankSmsParser.isKnownBank(sender) || UpiStore.trustedSenders(ctx).contains(code);

        StringBuilder body = new StringBuilder();
        for (SmsMessage m : msgs) if (m != null && m.getMessageBody() != null) body.append(m.getMessageBody());
        String text = body.toString();
        long when = msgs[0].getTimestampMillis() > 0 ? msgs[0].getTimestampMillis() : System.currentTimeMillis();
        String tag = "sms:" + code;

        BankSmsParser.Parsed p = BankSmsParser.parse(text);
        if (p == null) { if (known) UpiStore.addLog(ctx, tag, BankSmsParser.explain(text)); return; }
        if (!known && !BankSmsParser.looksLikeBankDebit(text)) { UpiStore.addLog(ctx, tag, "not_bank_sender"); return; }

        String review = known ? BankSmsParser.reviewReason(text) : "new_sender";
        String seenKey = p.rrn != null ? "rrn|" + p.rrn : "sms|" + code + "|" + (when / 60000L) + "|" + p.amount;
        if (!UpiStore.markSeen(ctx, UpiStore.keyedId(ctx, seenKey))) return; // same message delivered twice
        String dup = UpiStore.checkDuplicate(ctx, "sms", p.amount, when, p.receiver);
        if (UpiStore.DUP_DROP.equals(dup)) { UpiStore.addLog(ctx, tag, "duplicate"); return; }
        if (review == null && dup != null) review = dup;
        try {
            String key = p.rrn != null ? "rrn|" + p.rrn : "sms|" + code + "|" + (when / 60000L) + "|" + p.amount;
            String id = UpiStore.keyedId(ctx, key);
            JSONObject ev = new JSONObject()
                .put("id", id)
                .put("amount", p.amount)
                .put("timestamp", UpiStore.isoTime(when))
                .put("merchant", p.receiver == null ? JSONObject.NULL : p.receiver)
                .put("mode", "UPI")
                .put("channel", "sms");
            if (review != null) ev.put("review", review);
            UpiStore.add(ctx, ev);
            UpiStore.addLog(ctx, tag, review == null ? "captured" : "captured_review_" + review);
        } catch (JSONException ignored) { }
    }
}
