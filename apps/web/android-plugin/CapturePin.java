package app.fintrack.mobile;

/**
 * Rules for "This phone": the one FinTrack account a phone records payments for, and the name shown to other
 * accounts that sign in on it. Pure Java (no Android), so the rules are unit-tested off the phone.
 *
 * The phone name is only a label. It is stored on this phone only, never sent to the server, and never used to sign
 * in. Because anyone who signs in on the phone sees it, it may not look like an email address or a phone number.
 */
final class CapturePin {
    private CapturePin() {}

    static final int NAME_MAX = 30;

    /** The account's random id (UUID), as the server issues it. Nothing else is accepted as an owner. */
    static boolean isAccountId(String s) {
        return s != null && s.matches("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
    }

    /** The public identity key of the FinTrack server the link was made on (empty = not known, e.g. older versions). */
    static boolean isServerKey(String s) {
        return s != null && (s.isEmpty() || s.matches("^[A-Za-z0-9+/=_-]{16,200}$"));
    }

    /** Cleaned phone name, or null if it is not allowed. Same rules as src/lib/phoneName.ts (tested against both). */
    static String cleanName(String raw) {
        if (raw == null) return null;
        String s = raw.trim().replaceAll("\\s+", " ");
        int n = s.codePointCount(0, s.length());
        if (n < 1 || n > NAME_MAX) return null;
        int digits = 0;
        for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            i += Character.charCount(cp);
            if (Character.isDigit(cp)) { digits++; continue; }
            if (Character.isLetter(cp) || Character.getType(cp) == Character.NON_SPACING_MARK
                || Character.getType(cp) == Character.COMBINING_SPACING_MARK) continue; // letters of any script, incl. Indic vowel signs
            if (" .'-_&()".indexOf(cp) >= 0) continue;
            return null; // @, slashes, symbols, emoji, control or direction characters
        }
        if (digits >= 7) return null; // looks like a phone number
        return s;
    }

    /** What happens when `who` (signed in) tries to become the phone's account while `current` holds it. */
    static String claim(String current, String who) {
        if (!isAccountId(who)) return "bad_account";
        if (current == null || current.isEmpty() || current.equals(who)) return "ok";
        return "held_by_other"; // only the owner's password (checked by the server) or the owner can let go
    }

    /** May the signed-in account change capture settings (SMS on/off, money received, apps, trusted senders)? */
    static boolean mayConfigure(String current, String signedIn) {
        return current == null || current.isEmpty() || current.equals(signedIn);
    }
}
