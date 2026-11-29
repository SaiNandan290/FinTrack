from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from sqlalchemy import func

from ..models import Budget, CategoryPriority, Goal, Income, Transaction, User, utcnow
from ..schemas import BudgetIn, GoalIn, GoalOut, IncomeIn, PriorityRuleIn
from ..services import analytics as an
from ..config import get_settings
from ..security import quota_available
from ..security import user_quota
from ..services import llm, optimizer
from ..services import personal_categorizer as pc
from ..services.priority import default_priority, normalize_category, user_rules
from ..services.rollover import ensure_current, rollover

router = APIRouter(prefix="/plan", tags=["plan"])
MonthQ = Query(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")


@router.get("/state")
def state(month: str | None = MonthQ, user: User = Depends(current_user), db: Session = Depends(get_db)):
    month = month or an.current_month()
    if month == an.current_month():
        ensure_current(db, user.id)
    inc, src = an.income_for(db, user.id, month)
    return {
        "month": month, "income": inc, "income_source": src,
        "goals": an.goals_progress(db, user.id, month),
        "budgets": [{"category": b.category, "monthly_limit": b.monthly_limit} for b in db.query(Budget).filter_by(user_id=user.id)],
        "priority_rules": [{"category": r.category, "priority": r.priority} for r in db.query(CategoryPriority).filter_by(user_id=user.id)],
        "pending_count": len(an.tx_in_month(db, user.id, month, pending=True)),
    }


@router.put("/income")
def set_income(body: IncomeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.query(Income).filter_by(user_id=user.id, month=body.month).first()
    if row:
        row.amount = body.amount
    else:
        db.add(Income(user_id=user.id, month=body.month, amount=body.amount))
    db.commit()
    return {"month": body.month, "amount": body.amount}


@router.get("/goals", response_model=list[GoalOut])
def goals(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.query(Goal).filter_by(user_id=user.id).all()


@router.post("/goals", response_model=GoalOut, status_code=201)
def add_goal(body: GoalIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = Goal(user_id=user.id, **body.model_dump())
    db.add(g)
    db.commit()
    return g


@router.put("/goals/{gid}", response_model=GoalOut)
def edit_goal(gid: int, body: GoalIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = db.get(Goal, gid)
    if not g or g.user_id != user.id:
        raise HTTPException(404, "Goal not found")
    for k, v in body.model_dump().items():
        setattr(g, k, v)
    db.commit()
    return g


@router.delete("/goals/{gid}", status_code=204)
def del_goal(gid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = db.get(Goal, gid)
    if not g or g.user_id != user.id:
        raise HTTPException(404, "Goal not found")
    db.delete(g)
    db.commit()


@router.put("/budgets")
def set_budget(body: BudgetIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cat = normalize_category(body.category)
    row = db.query(Budget).filter(Budget.user_id == user.id, func.lower(Budget.category) == cat.lower()).first()
    if row:
        row.monthly_limit = body.monthly_limit
    else:
        db.add(Budget(user_id=user.id, category=cat, monthly_limit=body.monthly_limit))
    db.commit()
    return {"category": cat, "monthly_limit": body.monthly_limit}


@router.delete("/budgets/{category}", status_code=204)
def del_budget(category: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(Budget).filter(Budget.user_id == user.id, func.lower(Budget.category) == category.lower()).delete(synchronize_session=False)
    db.commit()


@router.get("/categories")
def categories(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rules = user_rules(db, user.id)
    names = {c for (c,) in db.query(Transaction.category).filter_by(user_id=user.id, deleted=False).distinct()}
    names |= {b.category for b in db.query(Budget).filter_by(user_id=user.id)}
    return sorted(({"category": c, "priority": rules.get(c.lower()) or default_priority(c),
                    "user_rule": c.lower() in rules} for c in names), key=lambda r: r["category"])


@router.put("/priority-rules")
def set_rule(body: PriorityRuleIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    from .transactions import _set_category_rule

    cat = normalize_category(body.category)
    _set_category_rule(db, user.id, cat, body.priority)
    db.commit()
    return {"category": cat, "priority": body.priority}


@router.delete("/priority-rules/{category}", status_code=204)
def del_rule(category: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(CategoryPriority).filter(CategoryPriority.user_id == user.id, func.lower(CategoryPriority.category) == category.lower()).delete(
        synchronize_session=False)
    for t in db.query(Transaction).filter(Transaction.user_id == user.id, func.lower(Transaction.category) == category.lower()):
        if not t.priority_overridden:
            t.priority, t.updated_at = default_priority(t.category), utcnow()
    db.commit()


@router.get("/optimize")
def optimize(month: str | None = MonthQ, explain: bool = True, user: User = Depends(current_user),
             db: Session = Depends(get_db)):
    month = month or an.current_month()
    result = optimizer.optimize(db, user, month)
    text = optimizer.explain_fallback(result)
    if (explain and llm.provider() != "none" and result["plan"] and user.ai_enabled
            and quota_available(user.id, "ai_extras", get_settings().ai_extras_per_day)):
        try:
            brief = {k: result[k] for k in ("month", "income", "planned_spend", "target_savings", "total_cut", "projected_savings", "feasible", "message")}
            brief["plan"] = [{k: p[k] for k in ("category", "priority", "baseline", "recommended", "cut")} for p in result["plan"][:12]]
            out = llm.complete_text(
                "You are a concise personal-finance coach. Explain this optimised monthly budget in 3-5 sentences, "
                "mention which categories are cut and why (priority), and never invent numbers beyond this data. "
                f"Amounts are INR.\nData: {brief}")
            text = out or text
        except llm.LLMError:
            pass
    return {**result, "explanation": text}


@router.post("/rollover")
def manual_rollover(month: str | None = MonthQ, user: User = Depends(current_user), db: Session = Depends(get_db)):
    month = month or an.current_month()
    created = rollover(db, user.id, month)
    return {"month": month, "created": len(created), "ids": [t.id for t in created]}


@router.get("/learning")
def learning_status(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """How much FinTrack has learned from your own category choices (counts only)."""
    user_quota(user.id, "learning", per_min=20)
    lr = pc.build(db, user)
    return {"enabled": user.learn_categories is not False, "labels": lr.labels, "receivers": len(lr.memory),
            "categories": len(lr.model.class_docs),
            "model_ready": lr.model.n >= pc.MIN_EXAMPLES_FOR_MODEL and len(lr.model.class_docs) >= 2}


@router.post("/learning/evaluate")
def learning_evaluate(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Accuracy of built-in rules vs. your personalised categoriser on your own labelled spends (no names returned)."""
    user_quota(user.id, "learning_eval", per_min=2, per_day=30)
    return pc.evaluate(db, user)
