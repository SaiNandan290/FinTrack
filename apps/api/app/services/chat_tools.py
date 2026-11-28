"""Parameterised, read-only tools the LLM can call. The model never writes SQL and never sees raw DB access."""
import re

from sqlalchemy.orm import Session

from ..models import Budget, Transaction, User
from . import analytics as an
from . import optimizer

MONTH = {"type": "string", "description": "Month as YYYY-MM"}

TOOLS = [
    {"name": "get_month_summary",
     "description": "Income, total expense, savings, savings rate, spend by priority and payment method for a month.",
     "parameters": {"type": "object", "properties": {"month": MONTH}, "required": ["month"]}},
    {"name": "spend_by_category",
     "description": "Spending per category for a month, sorted high to low, with each category's priority.",
     "parameters": {"type": "object", "properties": {"month": MONTH}, "required": ["month"]}},
    {"name": "search_transactions",
     "description": "List individual transactions. Filter by month, category, payment method, amount range or text.",
     "parameters": {"type": "object", "properties": {
         "month": MONTH, "category": {"type": "string"}, "payment_method": {"type": "string"},
         "min_amount": {"type": "number"}, "max_amount": {"type": "number"}, "text": {"type": "string"},
         "limit": {"type": "integer", "description": "max rows, default 10, max 20"}}}},
    {"name": "compare_months",
     "description": "Compare two months: income, expense, savings and per-category change.",
     "parameters": {"type": "object", "properties": {"month_a": MONTH, "month_b": MONTH}, "required": ["month_a", "month_b"]}},
    {"name": "get_goals_progress", "description": "The user's savings goals with progress and required monthly saving.",
     "parameters": {"type": "object", "properties": {"month": MONTH}}},
    {"name": "get_budget_plan",
     "description": "Optimised budget for a month: recommended spend per category, cuts, projected savings.",
     "parameters": {"type": "object", "properties": {"month": MONTH}, "required": ["month"]}},
    {"name": "get_budget_limits", "description": "Per-category monthly budget limits the user has set or imported.",
     "parameters": {"type": "object", "properties": {}}},
]


def _month(v) -> str:
    return v if isinstance(v, str) and re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", v) else an.current_month()


def _ids(txs, n=20) -> list[str]:
    return [t.id for t in txs[:n]]


def execute(db: Session, user: User, name: str, args: dict) -> dict:
    args = args if isinstance(args, dict) else {}
    if name == "get_month_summary":
        m = _month(args.get("month"))
        s = an.summary(db, user, m)
        return {"month": m, "income": s["income"], "income_source": s["income_source"], "expense": s["expense"],
                "savings": s["savings"], "savings_rate": s["savings_rate"], "transaction_count": s["transaction_count"],
                "by_priority": s["by_priority"], "by_payment_method": s["by_payment_method"],
                "pending_recurring_total": s["pending_total"],
                "source_ids": _ids([t for t in an.tx_in_month(db, user.id, m) if t.kind == "expense"])}
    if name == "spend_by_category":
        m = _month(args.get("month"))
        s = an.summary(db, user, m)
        cats = {c["category"].lower() for c in s["by_category"]}
        return {"month": m, "total_expense": s["expense"], "categories": s["by_category"],
                "source_ids": _ids([t for t in an.tx_in_month(db, user.id, m) if t.kind == "expense"]), "n_categories": len(cats)}
    if name == "search_transactions":
        month = args.get("month")
        txs = an.tx_in_month(db, user.id, _month(month), pending=None) if month else (
            db.query(Transaction).filter_by(user_id=user.id, deleted=False).order_by(Transaction.date.desc()).limit(2000).all())
        if args.get("category"):
            c = str(args["category"]).lower()
            txs = [t for t in txs if c in t.category.lower()]
        if args.get("payment_method"):
            p = str(args["payment_method"]).lower()
            txs = [t for t in txs if p in t.payment_method.lower()]
        if isinstance(args.get("min_amount"), (int, float)):
            txs = [t for t in txs if t.amount >= args["min_amount"]]
        if isinstance(args.get("max_amount"), (int, float)):
            txs = [t for t in txs if t.amount <= args["max_amount"]]
        if args.get("text"):
            q = str(args["text"]).lower()
            txs = [t for t in txs if q in (t.description or "").lower() or q in t.category.lower()]
        limit = max(1, min(int(args.get("limit") or 10), 20))
        return {"match_count": len(txs), "total_amount": round(sum(t.amount for t in txs), 2),
                "transactions": [{"id": t.id, "date": t.date.isoformat(), "amount": t.amount, "category": t.category,
                                  "payment_method": t.payment_method, "priority": t.priority, "kind": t.kind,
                                  "note": "" if t.source == "upi" else (t.description or "")[:60]} for t in txs[:limit]],
                "source_ids": _ids(txs, limit)}
    if name == "compare_months":
        a, b = _month(args.get("month_a")), _month(args.get("month_b"))
        sa, sb = an.summary(db, user, a), an.summary(db, user, b)
        ca = {c["category"]: c["amount"] for c in sa["by_category"]}
        cb = {c["category"]: c["amount"] for c in sb["by_category"]}
        deltas = [{"category": k, a: ca.get(k, 0), b: cb.get(k, 0), "change": round(cb.get(k, 0) - ca.get(k, 0), 2)}
                  for k in sorted(set(ca) | set(cb))]
        return {"month_a": {"month": a, "income": sa["income"], "expense": sa["expense"], "savings": sa["savings"]},
                "month_b": {"month": b, "income": sb["income"], "expense": sb["expense"], "savings": sb["savings"]},
                "category_changes": sorted(deltas, key=lambda d: -abs(d["change"]))[:10], "source_ids": []}
    if name == "get_goals_progress":
        return {"goals": an.goals_progress(db, user.id, _month(args.get("month"))), "source_ids": []}
    if name == "get_budget_plan":
        m = _month(args.get("month"))
        r = optimizer.optimize(db, user, m)
        return {**{k: r[k] for k in ("month", "income", "planned_spend", "target_savings", "total_cut",
                                      "projected_savings", "feasible", "message")},
                "plan": [{k: p[k] for k in ("category", "priority", "baseline", "recommended", "cut")} for p in r["plan"][:15]],
                "source_ids": []}
    if name == "get_budget_limits":
        rows = db.query(Budget).filter_by(user_id=user.id).all()
        return {"limits": [{"category": b.category, "monthly_limit": b.monthly_limit} for b in rows], "source_ids": []}
    return {"error": f"unknown tool {name}"}
