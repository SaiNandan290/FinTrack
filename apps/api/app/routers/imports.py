import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import ValidationError
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import audit, current_user
from ..models import Budget, Transaction, User
from ..schemas import ImportCommit
from ..services import importer as imp
from ..services import llm
from ..services.categorizer import categorize
from ..services.priority import normalize_category, resolve_priority, user_rules

router = APIRouter(prefix="/import", tags=["import"])


async def _read(file: UploadFile):
    content = await file.read(imp.MAX_BYTES + 1)
    try:
        return imp.read_table(content, file.filename or "upload")
    except imp.ImportError_ as e:
        raise HTTPException(422, str(e))


@router.post("/preview")
async def preview(file: UploadFile = File(...), use_llm: bool = Form(False), user: User = Depends(current_user)):
    df = await _read(file)
    mapping = imp.detect_mapping(df)
    llm_used = False
    if use_llm and llm.provider() != "none":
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
async def commit(file: UploadFile = File(...), payload: str = Form(...), user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    try:
        body = ImportCommit.model_validate(json.loads(payload))
    except (ValueError, ValidationError) as e:
        raise HTTPException(422, f"Invalid payload: {str(e)[:200]}")
    df = await _read(file)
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
            row = db.query(Budget).filter(Budget.user_id == user.id, Budget.category.ilike(cat)).first()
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
    existing = set()
    if recs:
        lo, hi = min(r["date"] for r in recs), max(r["date"] for r in recs)
        for t in db.query(Transaction).filter(Transaction.user_id == user.id, Transaction.deleted.is_(False),
                                              Transaction.date >= lo, Transaction.date <= hi):
            existing.add((t.date, round(t.amount, 2), t.kind, t.category.lower(), (t.description or "").lower()))
    added = dupes = 0
    for r in recs:
        cat = normalize_category(r["category"] or categorize(r["description"]) or "Uncategorized")
        key = (r["date"], r["amount"], r["kind"], cat.lower(), (r["description"] or "").lower())
        if key in existing:
            dupes += 1
            continue
        db.add(Transaction(user_id=user.id, kind=r["kind"], amount=r["amount"], category=cat,
                           payment_method=r["payment_method"], priority=resolve_priority(cat, rules),
                           description=r["description"], date=r["date"], source="import"))
        added += 1
    db.commit()
    audit(db, user.id, "import_transactions", f"{added} added, {dupes} duplicates, {len(errors)} skipped")
    return {"mode": "transactions", "imported": added, "duplicates_skipped": dupes, "skipped": len(errors), "errors": errors[:20]}
