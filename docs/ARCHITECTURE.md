# Architecture

```
React (Vite, Tailwind, Recharts)  ──HTTPS/JSON──▶  FastAPI  ──SQLAlchemy──▶  PostgreSQL (SQLite in dev)
   │  PWA (desktop)                                  │  ├─ services: importer · priority · optimizer(LP) · analytics · rollover
   └─ Capacitor WebView (Android) ─ UpiQueue plugin  │  ├─ chat: tool-calling over the user's data (Gemini / Groq / offline fallback)
        NotificationListenerService → parse → redact │  └─ APScheduler: monthly rollover + email
        → app-private queue → JS uploads with token  └─ tables: users, transactions, category_priorities, incomes, goals, budgets,
                                                        app_logs, audit_logs, chat_logs, llm_eval_results
```

## Key decisions
| Topic | Decision | Why |
|---|---|---|
| One UI for PC + Android | Same React build; Capacitor wraps it | ~100% reuse, lightweight |
| Sync | Server is source of truth. Client-generated UUID per transaction ⇒ idempotent writes. `GET /transactions/sync?since=` returns changes incl. soft-delete tombstones. Clients refetch every 60 s and on focus; offline writes queue and replay | Spend logged on phone shows on PC without conflicts; last-write-wins |
| Priority | per-spend override > per-category user rule > keyword rules (fuzzy) > medium | User always wins; rules explainable |
| Optimiser | Linear programme (SciPy HiGHS): minimise Σ weight(priority)·cut subject to Σcut ≥ shortfall, cut ≤ cap(priority)·baseline, critical cap = 0 | Deterministic, provably never cuts critical, explains itself |
| Baseline spend | trailing-3-month average per category, else imported budget limit | Forward-looking plan |
| Monthly cycle | `rollover()` copies last month's *recurring + critical* expenses as `pending`; user confirms/edits amount. Runs on the 1st (APScheduler) and lazily on first visit of a month (free hosts sleep) | Idempotent |
| LLM role | Natural-language querying of the user's finances through 7 read-only parameterised tools; explanation of optimiser output; optional column-mapping assistant | Not a general chatbot; no raw SQL, no raw DB access |
| LLM privacy | Only tool results (aggregates / few rows) reach the provider; for imports only headers + 3 sample rows, and only if the user ticks the box | Data minimisation |
| Scheduler vs n8n | APScheduler in-process | One fewer service to deploy; swap for n8n by calling `POST /plan/rollover` |

## Deviations from the first plan (and why)
* Android plugin is **Java**, not Kotlin: the Capacitor template is Java-only, so no Gradle changes are needed.
* Auth uses **bearer access + refresh tokens** (not an httpOnly cookie): the Android WebView and a separately-hosted web app make cross-site cookies unreliable.
* There is **no vector-RAG**. Retrieval is structured tool-calling against the database, which is more accurate for numeric questions and is what the rubric calls "natural-language database querying".
* Server-side anomaly detection uses a robust z-score (MAD); IsolationForest lives in `ml/` and is compared against it there. Keeping scikit-learn out of the API image keeps it small.
* Money is stored as float rounded to 2 dp. For a production ledger, switch to integer paise.
* Tables are created with `create_all`; there are no Alembic migrations yet.
