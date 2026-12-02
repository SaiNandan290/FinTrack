import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..deps import audit, current_user
from ..models import Budget, Transaction, User
from ..schemas import ImportCommit
from ..security import quota_available, user_quota
from ..services import importer as imp
from ..services import llm
from ..services import personal_categorizer as pc
from ..services.priority import normalize_category, resolve_priority, user_rules

router = APIRouter(prefix="/import", tags=["import"])

# Plain `def` handlers on purpose: FastAPI runs them in a worker thread, so parsing a big spreadsheet or PDF
# never blocks the server's event loop (every other request keeps flowing).


def _read(file: UploadFile):
    content = file.file.read(imp.MAX_BYTES + 1)
    try:
        return imp.read_table(content, file.filename or "upload")
    except imp.ImportError_ as e:
        raise HTTPException(422, str(e))


@router.post("/preview")
def preview(file: UploadFile = File(...), use_llm: bool = Form(False), user: User = Depends(current_user)):
    user_quota(user.id, "import", per_min=10, per_day=200)
    df = _read(file)
    mapping = imp.detect_mapping(df)
    llm_used = False
    if (use_llm and user.ai_enabled and llm.provider() != "none"
            and quota_available(user.id, "ai_extras", get_settings().ai_extras_per_day)):
        refined = imp.refine_with_llm(df, mapping, llm.complete_json)
        llm_used, mapping = refined != mapping, refined
    mode = imp.suggest_mode(mapping)
    used = {v for v in mapping.values() if v}
    return {
        "filename": file.filename, "rows": len(df), "columns": list(df.columns), "mapping": mapping,
        "suggested_mode": mode, "llm_used": llm_used,
        "ignored_columns": [c for c in df.columns if c not in used],
        "sample": df.head(5).astype(object).where(df.head(5).notna(), "").astype(str).values.tolist(),
    }


@router.post("/commit")
def commit(file: UploadFile = File(...), payload: str = Form(..., max_length=5000), user: User = Depends(current_user),
           db: Session = Depends(get_db)):
    user_quota(user.id, "import", per_min=10, per_day=200)
    try:
        body = ImportCommit.model_validate(json.loads(payload))
    except (ValueError, ValidationError) as e:
        raise HTTPException(422, f"Invalid payload: {str(e)[:200]}")
    df = _read(file)
    m = body.mapping.model_dump()
    for col in {v for v in m.values() if v}:
        if col not in df.columns:
            raise HTTPException(422, f"Column '{col}' not found in file")

    if body.mode == "budget":
        try:
            rows, errors = imp.to_budget_rows(df, m)
        except imp.ImportError_ as e:
            raise HTTPException(422, str(e))
        n = 0
        for cat, limit in rows.items():
            cat = normalize_category(cat)
            row = db.query(Budget).filter(Budget.user_id == user.id, func.lower(Budget.category) == cat.lower()).first()
            if row:
                row.monthly_limit = round(limit, 2)
            else:
                db.add(Budget(user_id=user.id, category=cat, monthly_limit=round(limit, 2)))
            n += 1
        db.commit()
        audit(db, user.id, "import_budget", f"{n} categories")
        return {"mode": "budget", "imported": n, "skipped": len(errors), "errors": errors[:20]}

    try:
        recs, errors = imp.to_records(df, m)
    except imp.ImportError_ as e:
        raise HTTPException(422, str(e))
    rules = user_rules(db, user.id)
    uncategorised = {r["kind"] for r in recs if not r["category"]}
    learners = {k: pc.build(db, user, k) for k in uncategorised}
    existing = set()
    if recs:
        lo, hi = min(r["date"] for r in recs), max(r["date"] for r in recs)
        for t in db.query(Transaction).filter(Transaction.user_id == user.id, Transaction.deleted.is_(False),
                                              Transaction.date >= lo, Transaction.date <= hi):
            existing.add((t.date, round(t.amount, 2), t.kind, t.category.lower(), (t.description or "").lower()))
    added = dupes = 0
    for r in recs:
        if r["category"]:
            cat, cat_source = normalize_category(r["category"]), "import"  # the user's own label from their file
        else:
            if r["kind"] == "income":
                cat, cat_source = pc.categorize_income(learners.get("income"), r["description"])
            else:
                cat, cat_source = pc.categorize_for(learners.get("expense"), r["description"])
        key = (r["date"], r["amount"], r["kind"], cat.lower(), (r["description"] or "").lower())
        if key in existing:
            dupes += 1
            continue
        db.add(Transaction(user_id=user.id, kind=r["kind"], amount=r["amount"], category=cat,
                           payment_method=r["payment_method"], priority=resolve_priority(cat, rules),
                           description=r["description"], date=r["date"], source="import", category_source=cat_source))
        added += 1
    db.commit()
    audit(db, user.id, "import_transactions", f"{added} added, {dupes} duplicates, {len(errors)} skipped")
    return {"mode": "transactions", "imported": added, "duplicates_skipped": dupes, "skipped": len(errors), "errors": errors[:20]}
