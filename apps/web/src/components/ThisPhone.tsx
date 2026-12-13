// Settings → UPI auto-capture → "This phone" (Android app only): which FinTrack account this phone records payments for.
import { useState } from "react";
import { ApiError } from "../lib/api";
import { cleanPhoneName, PHONE_NAME_HINT, PHONE_NAME_MAX } from "../lib/phoneName";
import { claimPhone, handOverPhone, releasePhone, takeOrphanPhone, type PhonePin } from "../lib/upi";
import { Btn, Input, useToast } from "./ui";

/** Why the name form is open: capture is being turned on (notification access / bank SMS), or the owner renames. */
export type Naming = null | "notif" | "sms" | "rename";

const sinceText = (ms: number) => (ms ? ` · since ${new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : "");
const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong");

function NameForm({ title, intro, initial, saveLabel, onSave, onCancel }: {
  title: string; intro: string; initial: string; saveLabel: string; onSave: (name: string) => Promise<void>; onCancel?: () => void;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const valid = cleanPhoneName(name) !== null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-muted">{intro}</p>
      <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={PHONE_NAME_MAX + 10} aria-label="Phone name" autoCorrect="off" spellCheck={false} />
      <p className={`text-xs ${name && !valid ? "text-high" : "text-muted"}`}>{name && !valid ? "Use up to 30 letters, numbers or spaces - no email address, phone number or symbols." : PHONE_NAME_HINT}</p>
      <div className="flex flex-wrap gap-2">
        <Btn disabled={!valid || busy} onClick={async () => { setBusy(true); try { await onSave(name); } finally { setBusy(false); } }}>{saveLabel}</Btn>
        {onCancel && <Btn variant="soft" onClick={onCancel}>Cancel</Btn>}
      </div>
    </div>
  );
}

export default function ThisPhone({ pin, naming, setNaming, afterClaim, onChanged }: {
  pin: PhonePin | null; naming: Naming; setNaming: (n: Naming) => void;
  afterClaim: (why: Naming) => Promise<void>; onChanged: () => void;
}) {
  const toast = useToast();
  const [confirmStop, setConfirmStop] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [owner, setOwner] = useState({ email: "", password: "" });
  const [newName, setNewName] = useState("My phone");
  const [busy, setBusy] = useState(false);
  if (!pin) return null;

  const box = "space-y-2 rounded-2xl border border-line/60 p-3";

  // ---- this phone records for YOU
  if (pin.pinned && pin.mine) {
    if (!pin.name || naming === "rename") {
      return <div className={box}><NameForm
        title={pin.name ? "Rename this phone" : "Name this phone"}
        intro={pin.name ? "Anyone else who signs in on this phone sees this name, so they know whose payments it records."
          : "This phone records your payments. Give it a name so anyone else who signs in on it knows whose payments it records."}
        initial={pin.name || "My phone"} saveLabel="Save"
        onSave={async (n) => { try { await claimPhone(n); setNaming(null); toast("Phone name saved", "ok"); onChanged(); } catch (e) { toast(errText(e), "err"); } }}
        onCancel={pin.name ? () => setNaming(null) : undefined} /></div>;
    }
    return (
      <div className={box}>
        <p className="text-sm font-medium">This phone</p>
        <p className="text-xs text-muted">Records payments for <b className="text-text">your account</b>, shown to others as <b className="text-text">{pin.name}</b>{sinceText(pin.since)}. Payments made on it go to you even while you're signed out or someone else is signed in.</p>
        {!confirmStop ? (
          <div className="flex flex-wrap gap-2">
            <Btn variant="soft" onClick={() => setNaming("rename")}>Rename</Btn>
            <Btn variant="soft" onClick={() => setConfirmStop(true)}>Stop recording on this phone</Btn>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted">Payments already waiting for you stay yours and upload at your next sign-in. New payments wait for the next account that turns payment capture on here.</p>
            <div className="flex flex-wrap gap-2">
              <Btn variant="danger" onClick={async () => { try { await releasePhone(); setConfirmStop(false); toast("This phone no longer records payments for you", "ok"); onChanged(); } catch (e) { toast(errText(e), "err"); } }}>Stop recording</Btn>
              <Btn variant="soft" onClick={() => setConfirmStop(false)}>Cancel</Btn>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- this phone records for ANOTHER account
  if (pin.pinned) {
    return (
      <div className={box}>
        <p className="text-sm font-medium">This phone</p>
        <p className="text-xs text-muted">Records payments for <b className="text-text">{pin.name || "another account"}</b>{sinceText(pin.since)}. Payments made on it go to that account, not yours, even while you're signed in. Only that account can change the capture settings below.</p>
        {!switching ? <Btn variant="soft" onClick={() => setSwitching(true)}>Record for my account instead</Btn> : (
          <div className="space-y-2">
            <p className="text-xs text-muted">The owner of <b className="text-text">{pin.name || "that account"}</b> must confirm with their email and password. Your FinTrack server checks them; they are never stored on this phone. Payments already waiting for that account stay with it.</p>
            <Input type="email" value={owner.email} onChange={(e) => setOwner({ ...owner, email: e.target.value })} placeholder="Owner's email" aria-label="Owner's email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <Input type="password" value={owner.password} onChange={(e) => setOwner({ ...owner, password: e.target.value })} placeholder="Owner's password" aria-label="Owner's password" autoComplete="off" />
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={PHONE_NAME_MAX + 10} aria-label="New phone name" autoCorrect="off" spellCheck={false} />
            <p className={`text-xs ${newName && !cleanPhoneName(newName) ? "text-high" : "text-muted"}`}>{newName && !cleanPhoneName(newName) ? "Use up to 30 letters, numbers or spaces - no email address, phone number or symbols." : `New name for this phone. ${PHONE_NAME_HINT}`}</p>
            <div className="flex flex-wrap gap-2">
              <Btn disabled={busy || !owner.email.trim() || !owner.password || !cleanPhoneName(newName)} onClick={async () => {
                setBusy(true);
                try {
                  await handOverPhone(owner.email, owner.password, newName);
                  setSwitching(false); toast("This phone now records payments for you", "ok"); onChanged();
                } catch (e) { toast(errText(e), "err"); }
                finally { setOwner({ email: "", password: "" }); setBusy(false); } // the owner's password never lingers on screen
              }}>Confirm</Btn>
              <Btn variant="soft" onClick={() => { setSwitching(false); setOwner({ email: "", password: "" }); }}>Cancel</Btn>
            </div>
            <button type="button" className="text-xs text-muted underline" disabled={busy || !cleanPhoneName(newName)} onClick={async () => {
              setBusy(true);
              try { await takeOrphanPhone(newName); setSwitching(false); toast("This phone now records payments for you", "ok"); onChanged(); }
              catch (e) { toast(errText(e), "err"); }
              finally { setBusy(false); }
            }}>That account was deleted? Record for me without a password</button>
          </div>
        )}
      </div>
    );
  }

  // ---- no account yet: naming the phone links it to you (when capture is turned on, or it already is)
  if (naming === "notif" || naming === "sms" || pin.captureOn) {
    return <div className={box}><NameForm
      title="Name this phone"
      intro={naming ? "Before capture starts, name this phone. It will record payments for your account - even while you're signed out or someone else is signed in - and anyone else who signs in sees this name."
        : "Payment capture is on, but this phone doesn't record for any account yet. Name it to record payments for your account."}
      initial="My phone" saveLabel={naming ? "Save and continue" : "Record for my account"}
      onSave={async (n) => { try { await claimPhone(n); const why = naming; setNaming(null); onChanged(); await afterClaim(why); } catch (e) { toast(errText(e), "err"); } }}
      onCancel={naming ? () => setNaming(null) : undefined} /></div>;
  }
  return null;
}
