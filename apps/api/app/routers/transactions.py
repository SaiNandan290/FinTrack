import re
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import CategoryPriority, Transaction, User, utcnow
from ..schemas import ConfirmIn, SyncOut, TxIn, TxOut, TxPatch
from ..services import analytics as an
from ..services import personal_categorizer as pc
from ..services.priority import normalize_category, resolve_priority, user_rules

router = APIRouter(prefix="/transactions", tags=["transactions"])


def _set_category_rule(db: Session, user_id: int, category: str, priority: str) -> None:
    row = db.query(CategoryPriority).filter(CategoryPriority.user_id == user_id,
                                            func.lower(CategoryPriority.category) == category.lower()).first()
    if row:
        row.priority = priority
    else:
        db.add(CategoryPriority(user_id=user_id, category=category, priority=priority))
    now = utcnow()
    for t in db.query(Transaction).filter(Transaction.user_id == user_id, func.lower(Transaction.category) == category.lower()):
        if not t.priority_overridden:
            t.priority, t.updated_at = priority, now


def _owned(db: Session, user: User, tx_id: str) -> Transaction:
    t = db.get(Transaction, tx_id)
    if not t or t.user_id != user.id:
        raise HTTPException(404, "Transaction not found")
    return t


# Words that mean "I didn't choose - work it out from the note" when a NEW spend is added. "Miscellaneous"/"Misc" are
# NOT here: picking Miscellaneous is a real choice and is kept. Edits never auto-categorise.
_AUTO_WORDS = {"", "auto", "uncategorized", "uncategorised", "unknown", "none", "other", "others"}


def _resolve_category(db: Session, user: User, raw: str, description: str | None, *, allow_auto: bool,
                      kind: str = "expense") -> tuple[str, str]:
    """(category, category_source). The user's category wins. Only a brand-new spend with no real category is
    categorised automatically: first from the user's own past choices, then the built-in rules."""
    if allow_auto and (raw or "").strip().lower() in _AUTO_WORDS:
        if kind == "income":
            return pc.categorize_income(pc.build(db, user, "income"), description)
        return pc.categorize_for(pc.build(db, user), description)
    return normalize_category(raw), "user"


@router.post("", response_model=TxOut, status_code=201)
def upsert(body: TxIn, response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Create, or idempotently update when `id` (client UUID) already exists - safe for offline replays."""
    tx_id = body.id or str(uuid.uuid4())
    try:
        uuid.UUID(tx_id)
    except ValueError:
        raise HTTPException(422, "id must be a UUID")
    existing = db.get(Transaction, tx_id)
    if existing and existing.user_id != user.id:
        raise HTTPException(409, "id already in use")
    category, cat_source = _resolve_category(db, user, body.category, body.description, allow_auto=existing is None, kind=body.kind)
    rules = user_rules(db, user.id)
    t = existing or Transaction(id=tx_id, user_id=user.id, source="manual")
    t.kind, t.amount, t.category, t.category_source = body.kind, round(body.amount, 2), category, cat_source
    t.payment_method, t.description, t.date = body.payment_method.lower(), body.description, body.date
    t.is_recurring, t.status, t.deleted, t.updated_at = body.is_recurring, body.status, False, utcnow()
    if body.status == "confirmed":
        t.review_reason = None
    if body.priority:
        t.priority, t.priority_overridden = body.priority, not body.apply_priority_to_category
    else:
        t.priority, t.priority_overridden = resolve_priority(category, rules), False
    if not existing:
        db.add(t)
    else:
        response.status_code = 200
    db.flush()
    if body.priority and body.apply_priority_to_category:
        _set_category_rule(db, user.id, category, body.priority)
    db.commit()
    return t


@router.get("", response_model=list[TxOut])
def list_tx(month: str | None = Query(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"), kind: str | None = None,
            status: str | None = None, category: str | None = None, q: str | None = Query(None, max_length=100),
            limit: int = Query(200, ge=1, le=1000), offset: int = Query(0, ge=0),
            user: User = Depends(current_user), db: Session = Depends(get_db)):
    query = db.query(Transaction).filter(Transaction.user_id == user.id, Transaction.deleted.is_(False))
    if month:
        lo, hi = an.month_range(month)
        query = query.filter(Transaction.date >= lo, Transaction.date <= hi)
    if kind in ("expense", "income"):
        query = query.filter(Transaction.kind == kind)
    if status in ("confirmed", "pending"):
        query = query.filter(Transaction.status == status)
    if category:
        query = query.filter(func.lower(Transaction.category) == category.lower())
    query = query.order_by(Transaction.date.desc(), Transaction.created_at.desc())
    if q:  # description is encrypted at rest, so text search happens in Python
        ql = q.lower()
        rows = [t for t in query.all() if ql in (t.description or "").lower() or ql in t.category.lower()]
        return rows[offset:offset + limit]
    return query.offset(offset).limit(limit).all()


@router.get("/sync", response_model=SyncOut)
def sync(since: str | None = None, limit: int = Query(500, ge=1, le=2000),
         user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Delta sync: everything (including soft-deleted tombstones) changed after `since`."""
    query = db.query(Transaction).filter(Transaction.user_id == user.id)
    if since:
        try:
            query = query.filter(Transaction.updated_at > datetime.fromisoformat(since))
        except ValueError:
            raise HTTPException(422, "since must be an ISO timestamp")
    items = query.order_by(Transaction.updated_at.asc()).limit(limit).all()
    cursor = items[-1].updated_at.isoformat() if items else (since or "")
    return SyncOut(items=items, cursor=cursor)


@router.post("/confirm-pending")
def confirm_pending(month: str = Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$"), user: User = Depends(current_user),
                    db: Session = Depends(get_db)):
    n = 0
    for t in an.tx_in_month(db, user.id, month, pending=True):
        t.status, t.review_reason, t.updated_at = "confirmed", None, utcnow()
        n += 1
    db.commit()
    return {"confirmed": n}


@router.get("/{tx_id}", response_model=TxOut)
def get_one(tx_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return _owned(db, user, tx_id)


@router.patch("/{tx_id}", response_model=TxOut)
def patch(tx_id: str, body: TxPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _owned(db, user, tx_id)
    data = body.model_dump(exclude_unset=True)
    apply_cat = data.pop("apply_priority_to_category", False)
    pri = data.pop("priority", None)
    if "category" in data:
        data["category"], data["category_source"] = _resolve_category(db, user, data["category"], data.get("description", t.description), allow_auto=False)
    if "payment_method" in data:
        data["payment_method"] = data["payment_method"].lower()
    if "amount" in data:
        data["amount"] = round(data["amount"], 2)
    for k, v in data.items():
        setattr(t, k, v)
    if data.get("status") == "confirmed":
        t.review_reason = None
    if pri:
        t.priority, t.priority_overridden = pri, not apply_cat
    elif "category" in data and not t.priority_overridden:
        t.priority = resolve_priority(t.category, user_rules(db, user.id))
    t.updated_at = utcnow()
    db.flush()
    if pri and apply_cat:
        _set_category_rule(db, user.id, t.category, pri)
    db.commit()
    return t


@router.post("/{tx_id}/confirm", response_model=TxOut)
def confirm(tx_id: str, body: ConfirmIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _owned(db, user, tx_id)
    if body.amount is not None:
        t.amount = round(body.amount, 2)
    t.status, t.review_reason, t.updated_at = "confirmed", None, utcnow()
    db.commit()
    return t


@router.delete("/{tx_id}", status_code=204)
def delete(tx_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _owned(db, user, tx_id)
    t.deleted, t.updated_at = True, utcnow()  # soft delete so other devices learn about it via /sync
    db.commit()
    return Response(status_code=204)
