# Security notes

**Implemented**
* Argon2id password hashing; constant-time-ish login (dummy hash for unknown users).
* Rate limits: per client IP on login/register/refresh (real client IP behind a proxy via `TRUSTED_PROXY_HOPS`, which reads only the proxy-written X-Forwarded-For entry, so clients cannot spoof it), per account on login, and per user on AI endpoints. Memory per limiter is bounded.
* JWT access (30 min) + refresh (30 d), `type` and `iss` claims, and a **per-user `token_key`** in every token: tokens of a deleted account can never authenticate as another account (even if a database id is reused or the database is reset), and "Log out on all devices" revokes every token at once. SQLite tables use AUTOINCREMENT so ids are not reused.
* Production refuses to start without a strong `SECRET_KEY` and a `FIELD_ENCRYPTION_KEY`. In development a blank/weak `SECRET_KEY` is replaced by a random key stored in `apps/api/.dev-secret` (git-ignored); the old empty/default key is never used for signing.
* Strict Pydantic validation on every input (`extra="forbid"`, ranges, regex'd months, UUID ids, typed chat history); uniform 422 error shape; generic 500 body with request id (only the exception type is stored).
* Request bodies over `MAX_BODY_MB` (default 6) are rejected with 413; spreadsheet uploads are checked for "zip bombs" before parsing; parsing runs in worker threads so one big file cannot stall other requests.
* Per-user data isolation on every query; other users' ids return 404/409 (tested). Category filters are exact matches (no SQL wildcards).
* Transaction notes, chat logs and eval answers are Fernet-encrypted at rest. `FIELD_ENCRYPTION_KEY` supports rotation (`NEW,OLD`); data written by older versions with a key derived from `SECRET_KEY` stays readable. Decryption failures are logged.
* UPI capture: allow-listed payment apps; bank SMS via receive-only permission, Android-only delivery (`BROADCAST_SMS`), built-in bank sender list + structure check for other senders + one-tap trust; money received is logged as income only when the wording says the user's own account was credited (requests, failed payments, offers, wallet/reward and credit-card credits are rejected; phone-number senders, which carry "sent by mistake" scams, are never read); a debit and credit sharing a UPI reference (own-account transfer) and credits without a masked account are held for review; uncertain captures are stored as *pending* with a reason until the user confirms; captured income never overrides income the user declared; parsed and redacted on-device; the server rejects unknown fields and re-scrubs the merchant string. The on-phone queue is linked to the signed-in account. App data is excluded from Android backups.
* Server identity: the API signs challenges with a key only it has (`/health/identity`); the app pins it after login and switches server addresses automatically only to a server that proves the same identity.
* LLM: per-user consent (`ai_enabled`, off by default; nothing is sent to a provider before the user opts in), per-user minute/day quotas, a server-wide daily cap (`LLM_DAILY_CAP`) after which answers come from the offline assistant, read-only parameterised tools, provider error bodies not logged.
* Logs: only signed-in activity, auth attempts and server errors are written to the database; anonymous noise goes to stdout; request logs older than `APP_LOG_RETENTION_DAYS` are deleted daily. Account deletion removes the user's logs too.
* E-mail: STARTTLS with certificate verification; monthly e-mails are opt-in.
* Web: Content-Security-Policy (`script-src 'self'`), HSTS, frame/sniffing/referrer headers (`vercel.json`); API adds HSTS in production. Docs/OpenAPI disabled in prod, container runs as non-root.
* Personal categoriser (`services/personal_categorizer.py`): learns only from categories the user picked or imported (`category_source` "user"/"import"), never from its own guesses or from captured payments, so a fake SMS/notification cannot train it. It is rebuilt in memory per request from the user's own rows (bounded to 3,000), stores nothing new (receiver names stay encrypted in `transactions.description`), writes no model files (no pickle), keeps no cross-user cache, logs no names, and its evaluation returns counts only. Spend and income categories are learned separately. Clients cannot set `category_source` (strict schemas). Can be switched off per user.
* Admin area (`/admin/*`, `docs/ADMIN.md`): logs and testing tools are restricted to `is_admin` accounts (403 for others; the old user endpoints were removed). The flag cannot be set through the API; it is granted by a server command or a one-time `ADMIN_BOOTSTRAP_TOKEN` claim (only while no admin exists, constant-time comparison, password re-entry, 12+ character password, per-IP and per-user rate limits, audited). Admin endpoints expose technical logs only - no other user's financial data, notes, chats or e-mail; filters are validated and bounded.
* Supply chain: CI runs `pip-audit` and `npm audit` and fails on known-vulnerable dependencies.

**Known gaps / trade-offs**
* Tokens live in `localStorage`/WebView storage, so an XSS bug would expose them (mitigated by the CSP; no third-party scripts are loaded). Android Keystore-backed storage would need a native plugin.
* Rate limits and AI quotas are per process; use Redis if you run several instances.
* Development builds use plain http on your Wi-Fi (anyone on the same network can read that traffic). Use them on a network you trust, and a release build with an https API for everyday use.
* To recognise bank alerts from senders that are not on the built-in list, the app reads business (alphanumeric) SMS in memory (never stored).
* The optional Kaggle-trained categoriser (`ml/artifacts/categorizer.joblib`) is loaded with joblib, i.e. pickle: only use a file you trained yourself and keep it read-only. The personalised categoriser does not use pickle.
* No e-mail verification or password reset flow yet; registering with a taken e-mail returns 409 (reveals that the address has an account).
* On Google Play, SMS permissions are limited to default SMS/phone/assistant apps and notification-listener access needs review. Sideloading works for a personal project.

## AI key handling
The Gemini/Groq key is read only from `apps/api/.env` (or the host's environment variables). It is sent in an HTTP header, never put in a URL, never returned by any endpoint (`/chat/status` only says whether one is set), and the browser never sees it.

**Compare before you buy.** Share → FinTrack accepts plain text (plus, only if the user enables it, the text attached to a picture share - the picture is never opened) and adds no deep links; the shared text stays in
memory on the device until the Compare page takes it, links are discarded and the cleaned query is capped at 80
characters with markup and control/bidi characters removed. The server endpoint `/compare/context` takes only
`kind=grocery|food` (validated enum, per-user rate limit) and returns the user's own budget and per-app spend. The
native `openApp` method opens only an allow-listed app id with an `https` URL on that app's own host, so a compromised
page cannot launch arbitrary intents; Android package visibility is limited to the 7 named packages.
