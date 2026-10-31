"""Priority-weighted budget optimiser (linear programme).

minimise   sum_i  w[p_i] * cut_i
subject to sum_i cut_i >= shortfall            (shortfall = target savings - (income - planned spend))
           0 <= cut_i <= cap[p_i] * baseline_i  (critical caps are 0: critical spends are never cut)
"""
import math
from collections import defaultdict

from scipy.optimize import linprog
from sqlalchemy.orm import Session

from ..models import Budget, Transaction, User
from . import analytics as an
from .priority import resolve_priority, user_rules

CAPS = {"critical": 0.0, "high": 0.10, "medium": 0.30, "low": 0.60}
WEIGHTS = {"critical": 1000.0, "high": 4.0, "medium": 2.0, "low": 1.0}


def baseline(db: Session, user: User, month: str) -> list[dict]:
    """Planned monthly spend per category = trailing 3-month average (months with data), else budget limit."""
    window = [an.shift_month(month, -i) for i in range(3)]
    per_month: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    pri_weight: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    months_with_data = set()
    for m in window:
        for t in an.tx_in_month(db, user.id, m, pending=None):
            if t.kind != "expense":
                continue
            months_with_data.add(m)
            per_month[t.category][m] += t.amount
            pri_weight[t.category][t.priority] += t.amount
    n = max(len(months_with_data), 1)
    rules = user_rules(db, user.id)
    rows: dict[str, dict] = {}
    for cat, mm in per_month.items():
        pw = pri_weight[cat]
        rows[cat.lower()] = {
            "category": cat,
            "baseline": round(sum(mm.values()) / n, 2),
            "priority": rules.get(cat.lower()) or max(pw, key=pw.get),
            "basis": "history",
        }
    for b in db.query(Budget).filter_by(user_id=user.id).all():
        if b.category.lower() not in rows and b.monthly_limit > 0:
            rows[b.category.lower()] = {
                "category": b.category, "baseline": round(b.monthly_limit, 2),
                "priority": resolve_priority(b.category, rules), "basis": "budget_limit",
            }
    return sorted(rows.values(), key=lambda r: -r["baseline"])


def monthly_savings_target(db: Session, user: User, month: str) -> tuple[float, list[dict]]:
    goals = [g for g in an.goals_progress(db, user.id, month) if g["active"] or g["start_month"] > month]
    active = [g for g in goals if g["active"]]
    return round(sum(g["monthly_required"] for g in active), 2), active


def optimize(db: Session, user: User, month: str, override_target: float | None = None) -> dict:
    income, income_source = an.income_for(db, user.id, month)
    rows = baseline(db, user, month)
    planned = round(sum(r["baseline"] for r in rows), 2)
    goal_target, goals = monthly_savings_target(db, user, month)
    target = override_target if override_target is not None else goal_target
    shortfall = round(target - (income - planned), 2)

    idx = [i for i, r in enumerate(rows) if CAPS[r["priority"]] > 0 and r["baseline"] > 0]
    cuts = [0.0] * len(rows)
    feasible, message = True, ""
    max_cut = round(sum(CAPS[rows[i]["priority"]] * rows[i]["baseline"] for i in idx), 2)

    if not rows:
        feasible, message = False, "No spending history or budget limits yet - add transactions or import a budget file."
    elif income <= 0:
        feasible, message = False, "Add your monthly income to get a savings plan."
    elif shortfall <= 0:
        message = "You're already on track: planned spending leaves enough for your savings target."
    elif idx:
        c = [WEIGHTS[rows[i]["priority"]] for i in idx]
        bounds = [(0.0, CAPS[rows[i]["priority"]] * rows[i]["baseline"]) for i in idx]
        take = min(shortfall, max_cut)
        res = linprog(c, A_ub=[[-1.0] * len(idx)], b_ub=[-take], bounds=bounds, method="highs")
        if res.success:
            for k, i in enumerate(idx):
                cuts[i] = round(float(res.x[k]), 2)
        if shortfall > max_cut + 0.01:
            feasible = False
            message = (
                f"Even after the maximum allowed cuts (never touching critical spends) you'd still be "
                f"{shortfall - max_cut:,.0f} short of this month's target."
            )
    else:
        feasible, message = False, "Everything you spend on is critical, so there is nothing safe to cut."

    plan = []
    for r, cut in zip(rows, cuts):
        plan.append({**r, "cut": cut, "recommended": round(r["baseline"] - cut, 2),
                     "cut_pct": round(cut / r["baseline"], 4) if r["baseline"] else 0.0})
    total_cut = round(sum(cuts), 2)
    projected = round(income - (planned - total_cut), 2)

    result = {
        "month": month, "income": round(income, 2), "income_source": income_source,
        "planned_spend": planned, "target_savings": target, "shortfall": max(shortfall, 0.0),
        "total_cut": total_cut, "projected_savings": projected, "feasible": feasible,
        "max_possible_cut": max_cut, "message": message, "plan": plan, "goals": goals,
    }
    if not feasible and goals and income > 0 and projected > 0:
        remaining = sum(max(g["target_amount"] - g["saved_so_far"], 0) for g in goals)
        result["suggested_months"] = math.ceil(remaining / projected)
    return result


def explain_fallback(r: dict) -> str:
    if not r["plan"]:
        return r["message"]
    parts = [r["message"]] if r["message"] else []
    cuts = sorted((p for p in r["plan"] if p["cut"] > 0), key=lambda p: -p["cut"])
    if cuts:
        top = ", ".join(f"{p['category']} (-{p['cut']:,.0f}, {p['priority']})" for p in cuts[:4])
        parts.append(f"To reach your {r['target_savings']:,.0f} savings target, trim: {top}. Critical spends are untouched.")
    parts.append(f"Projected savings: {r['projected_savings']:,.0f} on income of {r['income']:,.0f}.")
    return " ".join(parts)
