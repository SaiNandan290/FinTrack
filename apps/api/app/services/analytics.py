import calendar
import statistics
from collections import defaultdict
from datetime import date

from sqlalchemy.orm import Session

from ..models import Budget, Goal, Income, Transaction, User


def month_of(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def month_range(month: str) -> tuple[date, date]:
    y, m = int(month[:4]), int(month[5:7])
    return date(y, m, 1), date(y, m, calendar.monthrange(y, m)[1])


def shift_month(month: str, delta: int) -> str:
    y, m = int(month[:4]), int(month[5:7])
    idx = y * 12 + (m - 1) + delta
    return f"{idx // 12:04d}-{idx % 12 + 1:02d}"


def current_month() -> str:
    return month_of(date.today())


def tx_in_month(db: Session, user_id: int, month: str, *, pending: bool | None = False) -> list[Transaction]:
    """pending=False -> confirmed only, True -> pending only, None -> both."""
    lo, hi = month_range(month)
    q = db.query(Transaction).filter(
        Transaction.user_id == user_id, Transaction.deleted.is_(False), Transaction.date >= lo, Transaction.date <= hi
    )
    if pending is False:
        q = q.filter(Transaction.status == "confirmed")
    elif pending is True:
        q = q.filter(Transaction.status == "pending")
    return q.order_by(Transaction.date.desc()).all()


def income_for(db: Session, user_id: int, month: str) -> tuple[float, str]:
    row = db.query(Income).filter_by(user_id=user_id, month=month).first()
    if row:
        return row.amount, "declared"
    actual = sum(t.amount for t in tx_in_month(db, user_id, month) if t.kind == "income")
    if actual > 0:
        return actual, "transactions"
    prev = (
        db.query(Income).filter(Income.user_id == user_id, Income.month < month).order_by(Income.month.desc()).first()
    )
    if prev:
        return prev.amount, "carried_forward"
    return 0.0, "none"


def _majority_priority(items: list[Transaction]) -> str:
    w: dict[str, float] = defaultdict(float)
    for t in items:
        w[t.priority] += t.amount
    return max(w, key=w.get)


def summary(db: Session, user: User, month: str) -> dict:
    txs = tx_in_month(db, user.id, month)
    pending = tx_in_month(db, user.id, month, pending=True)
    exp = [t for t in txs if t.kind == "expense"]
    total = round(sum(t.amount for t in exp), 2)
    income, income_source = income_for(db, user.id, month)

    by_cat: dict[str, list[Transaction]] = defaultdict(list)
    for t in exp:
        by_cat[t.category].append(t)
    by_category = sorted(
        (
            {
                "category": c,
                "amount": round(sum(t.amount for t in items), 2),
                "count": len(items),
                "priority": _majority_priority(items),
            }
            for c, items in by_cat.items()
        ),
        key=lambda r: -r["amount"],
    )
    for r in by_category:
        r["share"] = round(r["amount"] / total, 4) if total else 0

    def group(keyfn):
        d: dict[str, float] = defaultdict(float)
        for t in exp:
            d[keyfn(t)] += t.amount
        return sorted(
            ({"name": k, "amount": round(v, 2), "share": round(v / total, 4) if total else 0} for k, v in d.items()),
            key=lambda r: -r["amount"],
        )

    lo, hi = month_range(month)
    daily_map: dict[date, float] = defaultdict(float)
    for t in exp:
        daily_map[t.date] += t.amount
    daily = [
        {"date": date(lo.year, lo.month, d).isoformat(), "amount": round(daily_map.get(date(lo.year, lo.month, d), 0), 2)}
        for d in range(1, hi.day + 1)
    ]

    budgets = {b.category.lower(): b for b in db.query(Budget).filter_by(user_id=user.id).all()}
    actual_by_cat = {r["category"].lower(): r["amount"] for r in by_category}
    budget_vs_actual = [
        {
            "category": b.category,
            "limit": b.monthly_limit,
            "actual": actual_by_cat.get(k, 0.0),
            "used_pct": round(actual_by_cat.get(k, 0.0) / b.monthly_limit, 3) if b.monthly_limit else None,
        }
        for k, b in budgets.items()
    ]
    return {
        "month": month,
        "income": round(income, 2),
        "income_source": income_source,
        "expense": total,
        "savings": round(income - total, 2),
        "savings_rate": round((income - total) / income, 4) if income else None,
        "transaction_count": len(exp),
        "by_category": by_category,
        "by_priority": group(lambda t: t.priority),
        "by_payment_method": group(lambda t: t.payment_method),
        "daily": daily,
        "budget_vs_actual": budget_vs_actual,
        "pending_count": len(pending),
        "pending_review_count": sum(1 for t in pending if t.review_reason),
        "pending_total": round(sum(t.amount for t in pending if t.kind == "expense"), 2),
        "anomalies": anomalies(db, user.id, month),
    }


def trend(db: Session, user: User, months: int = 6, upto: str | None = None) -> dict:
    end = upto or current_month()
    rows = []
    for i in range(months - 1, -1, -1):
        m = shift_month(end, -i)
        txs = tx_in_month(db, user.id, m)
        exp = round(sum(t.amount for t in txs if t.kind == "expense"), 2)
        inc, _ = income_for(db, user.id, m)
        rows.append({"month": m, "income": round(inc, 2), "expense": exp, "savings": round(inc - exp, 2)})
    return {"months": rows, "forecast": forecast([r["expense"] for r in rows], shift_month(end, 1))}


def forecast(series: list[float], next_month: str) -> dict:
    """Weighted moving average with damped trend. Baseline only; ml/forecast.py compares stronger models."""
    s = [x for x in series if x > 0]
    if len(s) < 2:
        return {"month": next_month, "expense": s[-1] if s else 0.0, "method": "last_value"}
    last3 = s[-3:]
    weights = [0.2, 0.3, 0.5][-len(last3):]
    wma = sum(w * x for w, x in zip(weights, last3)) / sum(weights)
    slope = (s[-1] - s[0]) / (len(s) - 1)
    return {"month": next_month, "expense": round(max(wma + 0.3 * slope, 0), 2), "method": "wma_damped_trend"}


def anomalies(db: Session, user_id: int, month: str) -> list[dict]:
    """Modified z-score (median/MAD) per category; flags unusually large spends in `month`."""
    all_tx = (
        db.query(Transaction)
        .filter(Transaction.user_id == user_id, Transaction.deleted.is_(False), Transaction.kind == "expense",
                Transaction.status == "confirmed")
        .all()
    )
    by_cat: dict[str, list[Transaction]] = defaultdict(list)
    for t in all_tx:
        by_cat[t.category.lower()].append(t)
    lo, hi = month_range(month)
    out = []
    for items in by_cat.values():
        if len(items) < 6:
            continue
        amounts = [t.amount for t in items]
        med = statistics.median(amounts)
        mad = statistics.median(abs(a - med) for a in amounts)
        if mad == 0:
            continue
        for t in items:
            if lo <= t.date <= hi:
                z = 0.6745 * (t.amount - med) / mad
                if z > 3.5:
                    out.append({"id": t.id, "category": t.category, "amount": t.amount, "date": t.date.isoformat(),
                                "typical": round(med, 2), "score": round(z, 1)})
    return sorted(out, key=lambda r: -r["score"])[:10]


def sankey(db: Session, user: User, month: str, top: int = 8) -> dict:
    s = summary(db, user, month)
    cats = s["by_category"]
    shown, rest = cats[:top], cats[top:]
    nodes = [{"name": "Income"}] + [{"name": c["category"]} for c in shown]
    links = [{"source": 0, "target": i + 1, "value": c["amount"]} for i, c in enumerate(shown)]
    if rest:
        nodes.append({"name": "Other categories"})
        links.append({"source": 0, "target": len(nodes) - 1, "value": round(sum(c["amount"] for c in rest), 2)})
    if s["savings"] > 0:
        nodes.append({"name": "Savings"})
        links.append({"source": 0, "target": len(nodes) - 1, "value": s["savings"]})
    return {"nodes": nodes, "links": [l for l in links if l["value"] > 0], "deficit": max(-s["savings"], 0)}


def goals_progress(db: Session, user_id: int, month: str) -> list[dict]:
    out = []
    for g in db.query(Goal).filter_by(user_id=user_id).all():
        end = shift_month(g.start_month, g.months - 1)
        active = g.start_month <= month <= end
        months_left = max(g.months - max(_months_between(g.start_month, month), 0), 1) if month >= g.start_month else g.months
        remaining = max(g.target_amount - g.saved_so_far, 0)
        out.append({
            "id": g.id, "name": g.name, "target_amount": g.target_amount, "saved_so_far": g.saved_so_far,
            "start_month": g.start_month, "end_month": end, "months": g.months, "active": active,
            "months_left": months_left, "monthly_required": round(remaining / months_left, 2) if remaining else 0.0,
            "progress": round(g.saved_so_far / g.target_amount, 4),
        })
    return out


def _months_between(a: str, b: str) -> int:
    return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7])
