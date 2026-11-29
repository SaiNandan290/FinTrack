# Administrator area

Logs and testing tools are available only to administrator accounts (**Admin** in the sidebar, or Settings → *Admin tools* on a phone):

| Tool | What it shows / does |
|---|---|
| Overview | number of users, admins, spends, captured UPI payments; requests, server errors and failed sign-ins in the last 24 h; AI calls today vs. the daily cap |
| AI assistant | provider, model, which keys are set; **Test AI connection**; **Test server connection**; **Run quality check** (accuracy / invented numbers / relevance) |
| Category learning - evaluation | built-in rules vs. personalised categoriser (prequential), on the admin's own data |
| Request log | every signed-in request, sign-in attempts and server errors (newest first, filters, "Load older") |
| Security activity | sign-ins, failed sign-ins, registrations, imports, UPI uploads, consent changes, deletions, admin grants - all accounts |
| This phone (app only) | the capture log (which app/SMS sender, time, result code) and the bank-SMS tester with the masked copy |

**What admins can NOT see:** another user's spends, notes, chats, budgets or e-mail address. Logs show user *numbers*, paths, status codes and timings only. Quality checks and the learning evaluation run on the admin's own account.

Regular users keep: notification/SMS capture switches, "Needs your decision" (trust a new SMS sender, allow a payment app), Find my PC, category learning on/off, AI consent, export and account deletion.

## Making yourself administrator (choose one)
Admin rights can never be set through the normal API or by registering a particular e-mail (e-mails are not verified, so that would let anyone take it).

1. **Server command** (local PC, or any host with a shell):
   ```bash
   cd apps/api
   python -m app.scripts.make_admin --email you@example.com          # --revoke to remove
   ```
2. **One-time code** (hosts without a shell, e.g. Render free): set `ADMIN_BOOTSTRAP_TOKEN` to a long random value
   (`python -c "import secrets;print(secrets.token_urlsafe(32))"`), restart, sign in with an account whose password has **12+ characters**,
   open Settings → *I'm the administrator of this server*, enter the code and your password. It works only while **no** admin exists,
   is rate-limited, and every attempt is in the security log. **Remove `ADMIN_BOOTSTRAP_TOKEN` afterwards.**

Sign out and in again (or refresh) after being granted admin rights.
