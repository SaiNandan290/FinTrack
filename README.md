# FinTrack - AI personal finance tracker, budget optimiser and adviser

Web (PWA) + Android app sharing one React codebase and one FastAPI backend.

| Capability | Where |
|---|---|
| Import any budget file (CSV/XLSX/JSON/PDF), any columns/categories, optional AI-assisted column mapping | `apps/api/app/services/importer.py`, `/import/*`, `pages/Import.tsx` |
| Salary + goals ("₹X in N months") | `/plan/income`, `/plan/goals`, `pages/Plan.tsx` |
| Manual spends (amount, category, payment method) | `/transactions`, `components/TxForm.tsx` |
| Auto priority + user override (per spend or per category) | `services/priority.py` |
| Priority-aware optimiser (LP) + plain-language explanation | `services/optimizer.py`, `/plan/optimize` |
| Monthly cycle, recurring critical payments pre-filled for confirmation, email | `services/rollover.py`, `scheduler.py` |
| Compare before you buy: Share → FinTrack from shopping / food apps (or paste on the website) opens the same item in Blinkit, Zepto, Instamart, BigBasket, JioMart, Swiggy, Zomato or magicpin in one tap, with your category budget and this month's spend per app. The item never leaves the device |
| Android UPI capture of money out (spends) and money in (income) from notifications + optional bank-SMS capture, with on-device redaction | `apps/web/android-plugin/*`, `routers/upi.py` |
| "This phone": the phone records payments for the one account that turned capture on (named phone, shown to others who sign in), not for whoever is signed in; switching needs that account's password, checked by the server | `UpiStore.java`, `CapturePin.java`, `components/ThisPhone.tsx`, `/upi/phone-handover` |
| Cross-device sync | `/transactions/sync`, 60 s polling + focus refetch, offline queue in `lib/api.ts` |
| Visuals: priority ring, donut, treemap, Sankey, calendar heatmap, trend + forecast | `components/charts.tsx`, `pages/Visualize.tsx` |
| Finance chatbot with tool-calling and source citations | `services/chat.py`, `chat_tools.py`, `pages/Chat.tsx` |
| LLM evaluation (accuracy, groundedness, hallucination, relevance) | `services/llm_eval.py`, Settings → quality check |
| Data science (cleaning, EDA, classifier, anomaly, forecast) | `ml/` |
| DB tables for users, transactions, results, logs | `app/models.py` |

## Run locally
```bash
# API
cd apps/api && python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env            # add GEMINI_API_KEY for the AI chat (works offline without it)
python -m pytest -q             # 29 tests
uvicorn app.main:app --reload   # http://localhost:8000/docs

# Web
cd apps/web && cp .env.example .env && npm install && npm run dev      # http://localhost:5173
```
Or `docker compose -f infra/docker-compose.yml up --build` for API + Postgres.

Demo data: `python -m app.scripts.seed --file "<csv>"` (run from `apps/api`).

## Android
Full guide: `docs/ANDROID.md` (includes setup for another drive such as E: and a troubleshooting table for stale C: paths; run `npm run android:doctor`).
```bash
cd apps/web && npm install
npm run android:dev                                   # emulator + local API over http (development only)
npm run android:setup -- --api https://your-api.example.com   # https build
npm run android:open                                  # opens Android Studio, then press Run
```
On the phone: Settings → UPI auto-capture → turn on notification access for FinTrack. Parser tests: `sh apps/web/scripts/test-upi-parser.sh`. Server-identity test: `PYTHON=<api venv python> npm run test:identity` (in `apps/web`).

## Deploy
* API → Render (`render.yaml`) or Fly/Railway; DB → Neon/Supabase free **Postgres** (`DATABASE_URL`, not SQLite: free hosts wipe their disk on every deploy).
* Required in production (`ENV=prod` refuses to start otherwise): `SECRET_KEY` (random, 32+ chars) and `FIELD_ENCRYPTION_KEY` (Fernet key - back it up). Also set `CORS_ORIGINS`, `TRUSTED_PROXY_HOPS=1` behind Render/Railway/Fly, and optionally `GEMINI_API_KEY` + `LLM_DAILY_CAP`.
* Web → Vercel/Cloudflare Pages with root `apps/web`, build `npm run build`, output `dist`, env `VITE_API_URL`. `vercel.json` sets a Content-Security-Policy and HSTS.
* Phone → `npm run android:release -- --api https://<your-api>` (signed release build, see `docs/ANDROID.md`).
* Administrator (logs + testing tools): `python -m app.scripts.make_admin --email you@example.com`, or the one-time `ADMIN_BOOTSTRAP_TOKEN` claim - see `docs/ADMIN.md`.
* Never run the demo seed script against production (it refuses when `ENV=prod`).
* Before going public, publish `docs/PRIVACY.md` (or your own notice) - AI features are opt-in per user.
* Free API tiers sleep when idle; the first request after a pause is slow and the 1st-of-month job may not fire. The app also runs the rollover on first visit of each month, so nothing is missed.

## Verified vs not verified
Verified in the build environment: 75 backend tests pass (including regression tests for every security fix) on the upgraded dependencies, with `pip-audit` and `npm audit` clean; the web app type-checks and builds, and every page renders in Chromium under the production Content-Security-Policy; the notification + bank-SMS parser harness passes; the "This phone" rules pass on a simulated phone running the real queue code (`scripts/test-phone-pin.sh`); the Android plugin compiles against stand-in Android/Capacitor classes; the server-identity test passes against real API processes (an impostor never receives the session); an existing database from the previous version upgrades in place with old notes readable.
**Not verified:** the Android build and the signed-release script on a device (no Android SDK available), bank SMS formats beyond the illustrative ones, the UI in a real browser (no screenshots taken), live Gemini/Groq calls (no keys; model names and free-tier limits change, so check `GEMINI_MODEL` / `GROQ_MODEL`), cloud deployment, SMTP delivery, and anything on the real Kaggle dataset. See `docs/EVALUATION.md`.
