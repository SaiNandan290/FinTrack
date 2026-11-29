"""Finance assistant: LLM with tool-calling over the user's own data, plus an offline rule-based fallback."""
import calendar
import re
import time
from datetime import date

from sqlalchemy.orm import Session

from ..models import ChatLog, User
from . import analytics as an
from . import chat_tools, llm, optimizer

SYSTEM = """You are FinTrack's personal-finance assistant for an Indian user (currency: INR, write amounts as ₹).
Today is {today}. The user's current month is {month}.

Rules:
1. Only discuss finance: the user's spending, budgets, goals, saving, investing basics, loans, taxes, banking, UPI and payments. For anything else reply in one sentence that you only help with finance.
2. For ANY question about the user's own money, you MUST call the provided tools. Never guess or compute figures from memory. Quote amounts exactly as the tools return them.
3. If a tool returns no data for the period, say there is no data - do not invent numbers.
4. Priorities mean: critical (rent, groceries, utilities - never cut), high, medium, low (cut first).
5. For general finance concepts, answer briefly and accurately; say when something depends on current rules or rates you cannot verify. This is educational information, not licensed financial advice.
6. Be concise. Do not mention transaction IDs; the app shows sources separately."""

FINANCE_WORDS = {
    "money", "spend", "spent", "spending", "budget", "save", "saving", "savings", "income", "salary", "expense", "expenses",
    "transaction", "category", "goal", "goals", "invest", "investment", "loan", "emi", "tax", "upi", "bank", "credit",
    "debit", "rent", "cost", "afford", "rupee", "rupees", "fund", "sip", "insurance", "interest", "inflation", "debt",
    "payment", "pay", "paid", "cut", "reduce", "plan", "advice", "compare", "cash", "card", "priority", "month", "₹",
}
MONTHS = {m.lower(): i for i, m in enumerate(calendar.month_name) if m}
MONTHS.update({m.lower(): i for i, m in enumerate(calendar.month_abbr) if m})


def month_label(m: str) -> str:
    return f"{calendar.month_name[int(m[5:7])]} {m[:4]}"


def parse_month(q: str) -> str:
    ql = q.lower()
    cur = an.current_month()
    if m := re.search(r"\b(\d{4})-(0[1-9]|1[0-2])\b", ql):
        return m.group(0)
    if "last month" in ql or "previous month" in ql:
        return an.shift_month(cur, -1)
    for name, num in MONTHS.items():
        if re.search(rf"\b{name}\b", ql):
            y = re.search(r"\b(20\d{2})\b", ql)
            year = int(y.group(1)) if y else (date.today().year if num <= date.today().month else date.today().year - 1)
            return f"{year:04d}-{num:02d}"
    return cur


def _inr(x: float) -> str:
    return f"₹{x:,.2f}"


def fallback(db: Session, user: User, q: str) -> tuple[str, list[dict]]:
    ql = q.lower()
    if not (set(re.findall(r"[\w₹]+", ql)) & FINANCE_WORDS):
        return "I can only help with finance questions - your spending, budget, goals, and general money topics.", []
    month = parse_month(q)
    calls: list[dict] = []

    def run(name, args):
        res = chat_tools.execute(db, user, name, args)
        calls.append({"name": name, "args": args, "result": res})
        return res

    if "goal" in ql:
        g = run("get_goals_progress", {"month": month})["goals"]
        if not g:
            return "You haven't set any savings goals yet. Add one in the Plan tab.", calls
        return " ".join(
            f"{x['name']}: saved {_inr(x['saved_so_far'])} of {_inr(x['target_amount'])}; you need {_inr(x['monthly_required'])} per month "
            f"for the next {x['months_left']} months." for x in g), calls
    if re.search(r"\b(cut|reduce|optimi[sz]e|plan|advice|advise|afford|save more|trim)\b", ql):
        r = run("get_budget_plan", {"month": month})
        full = optimizer.optimize(db, user, month)
        return optimizer.explain_fallback(full), calls
    if "compare" in ql:
        months = re.findall(r"\b\d{4}-\d{2}\b", ql)
        a, b = (months + [an.shift_month(month, -1), month])[:2] if len(months) < 2 else months[:2]
        r = run("compare_months", {"month_a": a, "month_b": b})
        return (f"{month_label(a)}: spent {_inr(r['month_a']['expense'])}. {month_label(b)}: spent {_inr(r['month_b']['expense'])}."), calls
    s = run("spend_by_category", {"month": month})
    cats = s["categories"]
    for c in cats:
        if c["category"].lower() in ql:
            return f"In {month_label(month)} you spent {_inr(c['amount'])} on {c['category']} ({c['priority']} priority).", calls
    summ = run("get_month_summary", {"month": month})
    if not cats:
        return f"I don't have any spending recorded for {month_label(month)}.", calls
    if re.search(r"\b(most|highest|biggest|top|largest)\b", ql):
        return f"Your biggest category in {month_label(month)} was {cats[0]['category']} at {_inr(cats[0]['amount'])}.", calls
    if re.search(r"\b(how many|number of|count)\b", ql):
        return f"You logged {summ['transaction_count']} expense transactions in {month_label(month)}.", calls
    if re.search(r"\bsav", ql) and summ["income"]:
        return f"In {month_label(month)} your income was {_inr(summ['income'])} and you saved {_inr(summ['savings'])}.", calls
    out = f"In {month_label(month)} you spent {_inr(summ['expense'])}"
    if summ["income"]:
        out += f" against income of {_inr(summ['income'])}, leaving {_inr(summ['savings'])}"
    return out + f". Top category: {cats[0]['category']} ({_inr(cats[0]['amount'])}).", calls


def answer(db: Session, user: User, message: str, history: list[dict] | None = None, keep_calls: bool = False) -> dict:
    t0 = time.perf_counter()
    history = history or []
    text, calls, used, notice = None, [], llm.provider(), None
    if used != "none" and not user.ai_enabled:
        notice = "AI answers are off for your account, so this is a basic answer from your data. Turn them on with \"Enable AI\" on the Chat page."
        used = "none"
    if used != "none":
        try:
            sys_prompt = SYSTEM.format(today=date.today().isoformat(), month=an.current_month())
            text, calls = llm.run_chat(sys_prompt, history, message, chat_tools.TOOLS,
                                       lambda n, a: chat_tools.execute(db, user, n, a))
            if not text:
                text = None
        except llm.LLMError as e:
            notice = f"AI provider unavailable ({e}). Showing a basic answer from your data."
            text = None
    if text is None:
        if llm.provider() == "none" and notice is None:
            notice = "AI is not connected (no API key on the server), so this is a basic answer from your data."
        used = "offline"
        text, calls = fallback(db, user, message)
    sources = [{"tool": c["name"], "args": c["args"], "transaction_ids": (c["result"] or {}).get("source_ids", [])[:20]}
               for c in calls]
    latency = round((time.perf_counter() - t0) * 1000, 1)
    db.add(ChatLog(user_id=user.id, question=message, answer=text, provider=used, latency_ms=latency, sources=sources))
    db.commit()
    out = {"answer": text, "sources": sources, "provider": used, "latency_ms": latency, "notice": notice}
    if keep_calls:
        out["_calls"] = calls
    return out
