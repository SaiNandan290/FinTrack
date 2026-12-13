import hmac
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, current_user
from ..models import AuditLog, Transaction, User, utcnow
from ..schemas import PhoneHandoverIn, PhoneOrphanIn, TxOut, UpiBatch
from ..security import auth_limiter, check_account_attempts, handover_lock, hash_password, user_quota, verify_password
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


# ---- "This phone": which FinTrack account a phone records payments for ---------------------------------------------
# The link itself lives only on the phone. The server's one job is to check the current owner's password before the
# phone hands over to another signed-in account, and to tell the owner afterwards.
_HANDOVER_DUMMY = hash_password("dummy-password-for-timing")
_NO_MATCH = "Those details don't match the account this phone records for"


@router.post("/phone-handover", dependencies=[Depends(auth_limiter)])
def phone_handover(body: PhoneHandoverIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Confirms that the person switching the phone knows the CURRENT owner's password. Every failure gets the same
    answer (wrong email, wrong password, or an account the phone doesn't record for), so nothing can be learned about
    which emails exist. 5 failures lock the switch for that owner, and for the asking account, for 15 minutes."""
    if hmac.compare_digest(user.account_id, body.account_id):
        raise HTTPException(400, "This phone already records payments for you")
    caller_key, owner_key = f"caller:{user.id}", f"owner:{body.account_id}"
    if handover_lock.locked(caller_key, owner_key):
        raise HTTPException(429, "Too many tries. Wait 15 minutes and try again")
    check_account_attempts(body.email)  # shares the per-account sign-in limit
    owner = db.query(User).filter_by(email=body.email.lower()).first()
    ok = verify_password(body.password, owner.password_hash if owner else _HANDOVER_DUMMY)  # constant-ish time
    if not (owner and ok and hmac.compare_digest(owner.account_id, body.account_id)):
        handover_lock.fail(caller_key, owner_key)
        target = db.query(User).filter_by(account_id=body.account_id).first()
        if target:
            audit(db, target.id, "capture_handover_failed")
        audit(db, user.id, "capture_handover_failed", "asked")
        raise HTTPException(403, _NO_MATCH)
    audit(db, owner.id, "capture_handover", "your phone now records payments for another account")
    audit(db, user.id, "capture_handover", "a phone now records payments for this account")
    return {"ok": True}


@router.post("/phone-orphan")
def phone_orphan(body: PhoneOrphanIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """A phone still linked to an account that was deleted (e.g. from the PC) may be taken by another account without
    a password - there is no owner left to ask. If the account still exists, its owner must confirm as usual.
    The phone accepts this only from the same server the link was made on."""
    user_quota(user.id, "phone_orphan", per_min=5)
    if hmac.compare_digest(user.account_id, body.account_id):
        raise HTTPException(400, "This phone already records payments for you")
    if db.query(User.id).filter_by(account_id=body.account_id).first():
        raise HTTPException(403, "That account still exists - its owner must confirm with their email and password")
    audit(db, user.id, "capture_handover", "a phone of a deleted account now records payments for this account")
    return {"ok": True}


@router.get("/phone-handovers")
def phone_handovers(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """When (in the last 30 days) your password was used to hand a phone that recorded for you to another account."""
    since = utcnow() - timedelta(days=30)
    rows = (db.query(AuditLog.ts).filter(AuditLog.user_id == user.id, AuditLog.action == "capture_handover",
                                         AuditLog.detail.like("your phone%"), AuditLog.ts >= since)
            .order_by(AuditLog.ts.desc()).limit(5).all())
    return {"handovers": [r.ts.isoformat() + "Z" for r in rows]}
