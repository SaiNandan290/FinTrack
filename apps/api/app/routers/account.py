from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, current_user
from ..models import (AppLog, AuditLog, Budget, ChatLog, Goal, Income, LLMEvalResult, Transaction, User, CategoryPriority)
from ..schemas import Credentials, Strict
from ..security import verify_password
from pydantic import Field

router = APIRouter(prefix="/account", tags=["account"])


class DeleteIn(Strict):
    password: str = Field(min_length=1, max_length=128)


@router.get("/export")
def export(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Everything we store about you, as JSON."""
    tx = db.query(Transaction).filter_by(user_id=user.id).all()
    return {
        "user": {"email": user.email, "created_at": user.created_at.isoformat()},
        "transactions": [{c.name: getattr(t, c.name) for c in Transaction.__table__.columns if c.name != "user_id"} for t in tx],
        "incomes": [{"month": i.month, "amount": i.amount} for i in db.query(Income).filter_by(user_id=user.id)],
        "goals": [{"name": g.name, "target_amount": g.target_amount, "months": g.months, "start_month": g.start_month,
                   "saved_so_far": g.saved_so_far} for g in db.query(Goal).filter_by(user_id=user.id)],
        "budgets": [{"category": b.category, "monthly_limit": b.monthly_limit} for b in db.query(Budget).filter_by(user_id=user.id)],
    }


@router.get("/audit")
def audit_log(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(AuditLog).filter_by(user_id=user.id).order_by(AuditLog.id.desc()).limit(100).all()
    return [{"ts": r.ts.isoformat(), "action": r.action, "detail": r.detail} for r in rows]


@router.post("/delete")
def delete_account(body: DeleteIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(403, "Password is incorrect")
    uid = user.id
    for model in (Transaction, CategoryPriority, Income, Goal, Budget, ChatLog, LLMEvalResult):
        db.query(model).filter_by(user_id=uid).delete(synchronize_session=False)
    db.query(AuditLog).filter_by(user_id=uid).delete(synchronize_session=False)
    db.query(AppLog).filter_by(user_id=uid).delete(synchronize_session=False)
    db.delete(user)
    db.commit()
    audit(db, None, "account_deleted", f"user {uid}")
    return {"deleted": True}
