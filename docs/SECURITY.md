# Security notes

**Implemented**
* Argon2id password hashing; constant-time-ish login (dummy hash for unknown users); in-memory rate limit on auth routes.
* JWT access (30 min) + refresh (30 d) with a `type` claim so one can't be used as the other. Production refuses to start with the default secret.
* Strict Pydantic validation on every input (`extra="forbid"`, ranges, regex'd months, UUID ids); uniform 422 error shape; generic 500 body with request id, details only in logs.
* Per-user data isolation on every query; other users' ids return 404/409 (tested).
* Transaction notes, chat logs and eval answers are Fernet-encrypted at rest (`FIELD_ENCRYPTION_KEY`).
* UPI: allow-listed apps only, never SMS; parsed and redacted on-device; the server rejects unknown fields and re-scrubs the merchant string (VPAs, phone numbers, long digit runs, masked account numbers).
* LLM: tools are read-only and parameterised; model output never reaches SQL; prompts instruct refusal of non-finance topics.
* Audit log of logins, imports, UPI uploads, rollovers and deletion; `/account/export` and `/account/delete` for data rights.
* Security headers, CORS allow-list, docs/OpenAPI disabled in prod, containers run as non-root.

**Known gaps / trade-offs**
* Tokens live in `localStorage`/WebView storage, so XSS would expose them (no third-party scripts are loaded; CSP is a recommended hardening step). Moving to Android Keystore-backed storage needs a small native plugin.
* The rate limiter is per-process memory; use Redis if you run several instances.
* Encrypted fields use one server key; there is no per-user key or key rotation.
* No email verification or password reset flow yet.
* On Google Play, notification-listener access needs a policy declaration and review. Sideloading works for a personal project.

## AI key handling
The Gemini/Groq key is read only from `apps/api/.env` (or the host's environment variables). It is sent in an HTTP header, never put in a URL, never returned by any endpoint (`/chat/status` only says whether one is set), and the browser never sees it.
