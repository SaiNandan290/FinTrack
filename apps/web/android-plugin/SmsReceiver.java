package app.fintrack.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Captures bank debit SMS. Privacy rules enforced here:
 *  - does nothing unless the user switched SMS capture on in the app;
 *  - the sender is checked FIRST: anything that is not a bank-style sender ID (contacts, phone numbers, OTP services...)
 *    is dropped without its text ever being touched;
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
        if (!BankSmsParser.isBankSender(sender)) return; // not a bank: leave the message alone

        StringBuilder body = new StringBuilder();
        for (SmsMessage m : msgs) if (m != null && m.getMessageBody() != null) body.append(m.getMessageBody());
        String text = body.toString();
        long when = msgs[0].getTimestampMillis() > 0 ? msgs[0].getTimestampMillis() : System.currentTimeMillis();

        BankSmsParser.Parsed p = BankSmsParser.parse(text);
        if (p == null) { UpiStore.addLog(ctx, "sms:" + sender, BankSmsParser.explain(text)); return; }
        try {
            String key = p.rrn != null ? "rrn|" + p.rrn : "sms|" + sender + "|" + (when / 60000L) + "|" + p.amount;
            JSONObject ev = new JSONObject()
                .put("id", UpiStore.keyedId(ctx, key))
                .put("amount", p.amount)
                .put("timestamp", new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new Date(when)))
                .put("merchant", p.receiver == null ? JSONObject.NULL : p.receiver)
                .put("mode", "UPI");
            UpiStore.add(ctx, ev);
            UpiStore.addLog(ctx, "sms:" + sender, "captured");
        } catch (JSONException ignored) { }
    }
}
