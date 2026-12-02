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

# Phone's payment-mode code -> the app's payment methods (the same list the transaction form offers).
PAYMENT_METHOD = {"UPI": "upi", "NEFT": "net banking", "IMPS": "net banking", "RTGS": "net banking",
                  "NETBANKING": "net banking", "AUTOPAY": "net banking", "CREDIT_CARD": "credit card",
                  "DEBIT_CARD": "debit card", "ATM": "cash", "OTHER": "other"}


@router.post("/ingest", response_model=list[TxOut])
def ingest(body: UpiBatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Accepts events already redacted on the phone - payments made (spends) and money received (income).
    Idempotent on event id. Extra fields are rejected."""
    user_quota(user.id, "upi_ingest", per_min=30)
    rules = user_rules(db, user.id)
    learners: dict[str, pc.Learner] = {}  # built only if there is something new to categorise
    out = []
    n_in = 0
    for ev in body.events:
        existing = db.get(Transaction, ev.id)
        if existing:
            if existing.user_id == user.id:
                out.append(existing)
            continue
        merchant = sanitize_merchant(ev.merchant)
        kind = "income" if ev.direction == "credit" else "expense"
        if kind not in learners:
            learners[kind] = pc.build(db, user, kind)
        if kind == "income":
            # your past choice for this payer -> refund/salary/interest/cashback -> Income
            cat, cat_source = pc.categorize_income(learners[kind], merchant, ev.hint)
            n_in += 1
        else:
            # your past choice for this receiver -> your learned model -> built-in rules -> Miscellaneous
            cat, cat_source = pc.categorize_for(learners[kind], merchant)
        # Captures the phone was unsure about (sender seen for the first time, unclear wording, possible duplicate,
        # possible transfer between your own accounts) wait as "pending" until the user confirms; the rest count at once.
        t = Transaction(id=ev.id, user_id=user.id, kind=kind, amount=round(ev.amount, 2), category=cat,
                        payment_method=PAYMENT_METHOD[ev.mode], priority=resolve_priority(cat, rules), description=merchant,
                        date=ev.timestamp.date(), source="upi", updated_at=utcnow(),
                        status="pending" if ev.review else "confirmed", review_reason=ev.review, category_source=cat_source)
        db.add(t)
        out.append(t)
    db.commit()
    audit(db, user.id, "upi_ingest",
          f"{len(out)} events ({n_in} money in), {sum(1 for e in body.events if e.review)} to review")
    return out
