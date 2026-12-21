package app.fintrack.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Captures bank alert SMS - money out (logged as spends) and money in (logged as income). Privacy and safety rules:
 *  - does nothing unless the user switched SMS capture on in the app; money in can be switched off separately;
 *  - only Android itself can deliver to this receiver (manifest: android:permission="android.permission.BROADCAST_SMS");
 *  - the sender is checked FIRST: phone numbers (contacts, people) and promotional senders ("-P") are dropped without
 *    their text ever being touched - so "I sent you Rs 5000 by mistake, please return it" scams from a phone number are
 *    never logged;
 *  - payments from the built-in list of bank senders (BankHeaders) or senders the user chose to trust count
 *    immediately. Another business sender counts only if the message has the structure of a bank alert (masked account
 *    number + debit/credit wording) and is then held for one review ("new_sender");
 *  - money in counts only when the wording says YOUR account was credited; OTPs, payment requests, failed payments,
 *    offers ("pre-approved loan can be credited") and credit-card bill payments are ignored. A credit with no masked
 *    account number, or one with the same reference as a payment you just made (a transfer between your own
 *    accounts), waits for you to confirm;
 *  - the SMS text is parsed in memory and never stored or logged. Only amount, direction, the other party's name and
 *    time are queued; account digits and balance are never extracted; the RRN is only used to build a keyed-hash id.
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
        String text = BankSmsParser.clip(body.toString());
        long when = msgs[0].getTimestampMillis() > 0 ? msgs[0].getTimestampMillis() : System.currentTimeMillis();
        String tag = "sms:" + code;

        BankSmsParser.Parsed p = BankSmsParser.parseAny(text);
        if (p == null) { if (known) UpiStore.addLog(ctx, tag, BankSmsParser.explainAny(text)); return; }
        boolean masked = BankSmsParser.hasMaskedAccount(text);
        if (!known && !BankSmsParser.looksLikeBankAlert(text)) { UpiStore.addLog(ctx, tag, "not_bank_sender"); return; }
        if (p.credit && !UpiStore.creditsEnabled(ctx)) { UpiStore.addLog(ctx, tag, "credit_off"); return; }

        String review;
        if (!known) review = "new_sender";
        else if (p.credit) review = masked ? null : "unclear_wording";
        else review = BankSmsParser.reviewReason(text);
        // money in and money out have separate ids, so a debit and a credit sharing one UPI reference are both kept
        String prefix = p.credit ? "rrn-in|" : "rrn|";
        String key = p.rrn != null ? prefix + p.rrn : (p.credit ? "sms-in|" : "sms|") + code + "|" + (when / 60000L) + "|" + p.amount;
        String id = UpiStore.keyedId(ctx, key);
        if (!UpiStore.markSeen(ctx, id)) return; // same message delivered twice
        // the same UPI reference seen in the other direction = money moved between two of YOUR accounts
        if (review == null && p.rrn != null && UpiStore.wasSeen(ctx, UpiStore.keyedId(ctx, (p.credit ? "rrn|" : "rrn-in|") + p.rrn)))
            review = "possible_self_transfer";
        String dup = UpiStore.checkDuplicate(ctx, "sms", p.credit, p.amount, when, p.receiver);
        if (UpiStore.DUP_DROP.equals(dup)) { UpiStore.upgradeMode(ctx, p.credit, p.amount, when, p.mode); UpiStore.addLog(ctx, tag, "duplicate"); return; }
        if (review == null && dup != null) review = dup;
        try {
            JSONObject ev = new JSONObject()
                .put("id", id)
                .put("amount", p.amount)
                .put("timestamp", UpiStore.isoTime(when))
                .put("merchant", p.receiver == null ? JSONObject.NULL : p.receiver)
                .put("mode", p.mode)
                .put("channel", "sms");
            if (p.credit) { ev.put("direction", "credit"); if (p.hint != null) ev.put("hint", p.hint); }
            if (review != null) ev.put("review", review);
            UpiStore.add(ctx, ev);
            String base = p.credit ? "captured_in" : "captured";
            UpiStore.addLog(ctx, tag, review == null ? base : base + "_review_" + review);
        } catch (JSONException ignored) { }
    }
}
