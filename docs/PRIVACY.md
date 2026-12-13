# FinTrack privacy notice (template - adapt before publishing)

**Who runs it.** [Your name / project], contact: [e-mail]. FinTrack is a student project, not a bank or a licensed financial adviser.

**What is stored on the server**
* Your e-mail address and a hash of your password (the password itself is never stored).
* Transactions you add, import or capture: amount, date, category, payment method, priority, and an optional note (notes are encrypted at rest). Captured UPI payments and money received keep only amount, direction (in/out), time and the name of the other party (payee or payer); account numbers, UPI IDs, phone numbers, reference numbers and balances are removed on your phone before upload.
* Income, savings goals, budgets, category priorities, chat questions and answers (encrypted), and a security log of sign-ins and data changes. Request logs are deleted after 30 days.

**On your phone** (Android app, only if you turn the features on): items or restaurants you share to FinTrack (Compare before you buy) are cleaned on the phone and never sent to the server or stored; payment-app notifications and bank SMS are read on the phone to find payments you make and money you receive (money received can be switched off separately); their text is never stored or sent. Captured payments wait in app-private storage, linked to the one account the phone records for ("This phone", chosen when capture is turned on), until that account uploads them; another account signed in on the phone never receives them. The name you give the phone stays on the phone and is shown to anyone who signs in on it. The app's data is excluded from Android backups.

**Learning your categories.** When you pick or change a category, FinTrack uses that choice to categorise later payments to the same receiver (and similar ones). This happens only on the FinTrack server from your own data; nothing is sent to anyone and no separate copy is kept. You can turn it off in Settings.

**AI assistant (optional, off until you enable it).** When on, your question and the figures needed to answer it (totals, categories, amounts, dates and notes of matching transactions) are sent to the AI provider configured on the server (Google Gemini or Groq). On free plans the provider may use this data to improve its services; see their terms. Your e-mail, account numbers and UPI IDs are never sent. You can switch it off in Settings at any time.

**E-mail.** Only if you opt in: a monthly message listing recurring payments carried into the new month.

**Your rights.** Settings → *Download everything as JSON* (copy of your data) and *Delete my account and data* (permanent deletion of your data from the server and from the phone's upload queue). Under India's Digital Personal Data Protection Act, 2023 you may also contact [e-mail] for access, correction or deletion.

**Security.** See `docs/SECURITY.md`.
