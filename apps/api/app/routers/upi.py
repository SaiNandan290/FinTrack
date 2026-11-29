from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, current_user
from ..models import Transaction, User, utcnow
from ..schemas import TxOut, UpiBatch
from ..security import user_quota
from ..services import personal_categorizer as pc
from ..services.priority import resolve_priority, user_rules
from ..services.upi import sanitize_merchant

router = APIRouter(prefix="/upi", tags=["upi"])


@router.post("/ingest", response_model=list[TxOut])
def ingest(body: UpiBatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Accepts events already redacted on the phone. Idempotent on event id. Extra fields are rejected."""
    user_quota(user.id, "upi_ingest", per_min=30)
    rules = user_rules(db, user.id)
    learner = None  # built only if there is something new to categorise
    out = []
    for ev in body.events:
        existing = db.get(Transaction, ev.id)
        if existing:
            if existing.user_id == user.id:
                out.append(existing)
            continue
        merchant = sanitize_merchant(ev.merchant)
        if learner is None:
            learner = pc.build(db, user)
        # your past choice for this receiver -> your learned model -> built-in rules -> Miscellaneous
        cat, cat_source = pc.categorize_for(learner, merchant)
        # Captures the phone was unsure about (sender seen for the first time, unclear wording, possible duplicate
        # of a payment-app notification) wait as "pending" until the user confirms; everything else counts at once.
        t = Transaction(id=ev.id, user_id=user.id, kind="expense", amount=round(ev.amount, 2), category=cat,
                        payment_method="upi", priority=resolve_priority(cat, rules), description=merchant,
                        date=ev.timestamp.date(), source="upi", updated_at=utcnow(),
                        status="pending" if ev.review else "confirmed", review_reason=ev.review, category_source=cat_source)
        db.add(t)
        out.append(t)
    db.commit()
    audit(db, user.id, "upi_ingest", f"{len(out)} events, {sum(1 for e in body.events if e.review)} to review")
    return out
