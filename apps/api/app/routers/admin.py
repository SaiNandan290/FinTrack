"""Administrator area: system logs, security activity, AI connection test / quality check, learning evaluation.

Privacy by design: admins see technical logs (user ids, paths, status codes, timings, security events) but there is
NO endpoint to read another user's transactions, notes, chats or e-mail. Quality checks run on the admin's own data.
"""
import hmac
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..deps import audit, current_user, require_admin
from ..models import AppLog, AuditLog, LLMEvalResult, Transaction, User, utcnow
from ..schemas import Strict
from ..security import auth_limiter, user_quota, verify_password
from ..services import llm, llm_eval
from ..services import personal_categorizer as pc
from pydantic import Field

router = APIRouter(prefix="/admin", tags=["admin"])
MIN_ADMIN_PASSWORD = 12


class ClaimIn(Strict):
    token: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=1, max_length=128)


@router.get("/bootstrap")
def bootstrap_status(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Whether the one-time admin claim is currently possible (no secrets revealed)."""
    token = get_settings().admin_bootstrap_token
    has_admin = db.query(User).filter(User.is_admin.is_(True)).count() > 0
    return {"available": bool(token) and len(token) >= 24 and not has_admin and not user.is_admin}


@router.post("/claim", dependencies=[Depends(auth_limiter)])
def claim(body: ClaimIn, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Makes the signed-in account the first administrator. Works only while no admin exists and only with the
    server's ADMIN_BOOTSTRAP_TOKEN; the user's password must be re-entered and be at least 12 characters."""
    user_quota(user.id, "admin_claim", per_min=3, per_day=10, message="Too many attempts - try again later")
    token = get_settings().admin_bootstrap_token
    if not token or len(token) < 24 or db.query(User).filter(User.is_admin.is_(True)).count() > 0:
        raise HTTPException(404, "Not available")
    if not hmac.compare_digest(body.token.encode(), token.encode()) or not verify_password(body.password, user.password_hash):
        audit(db, user.id, "admin_claim_failed")
        raise HTTPException(403, "Wrong code or password")
    if len(body.password) < MIN_ADMIN_PASSWORD:
        raise HTTPException(422, f"Administrator accounts need a password of at least {MIN_ADMIN_PASSWORD} characters - register a new account with a longer password and claim with that")
    user.is_admin = True
    db.commit()
    audit(db, user.id, "admin_granted", "bootstrap claim")
    return {"is_admin": True, "next": "Remove ADMIN_BOOTSTRAP_TOKEN from the server settings now."}


@router.get("/stats")
def stats(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    day = utcnow() - timedelta(days=1)
    s = get_settings()
    return {
        "users": db.query(func.count(User.id)).scalar(),
        "admins": db.query(func.count(User.id)).filter(User.is_admin.is_(True)).scalar(),
        "transactions": db.query(func.count(Transaction.id)).filter(Transaction.deleted.is_(False)).scalar(),
        "captured_upi": db.query(func.count(Transaction.id)).filter(Transaction.source == "upi", Transaction.deleted.is_(False)).scalar(),
        "requests_24h": db.query(func.count(AppLog.id)).filter(AppLog.ts >= day).scalar(),
        "errors_24h": db.query(func.count(AppLog.id)).filter(AppLog.ts >= day, AppLog.status >= 500).scalar(),
        "failed_logins_24h": db.query(func.count(AuditLog.id)).filter(AuditLog.ts >= day, AuditLog.action == "login_failed").scalar(),
        "ai_calls_today": llm.calls_today(), "ai_daily_cap": s.llm_daily_cap,
        "log_retention_days": s.app_log_retention_days,
    }


@router.get("/logs")
def logs(level: str | None = Query(None, pattern="^(INFO|WARN|ERROR)$"), min_status: int | None = Query(None, ge=100, le=599),
         path: str | None = Query(None, max_length=100), user_id: int | None = Query(None, ge=1),
         before_id: int | None = Query(None, ge=1), limit: int = Query(100, ge=1, le=200),
         admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Request log (newest first). `path` matches the start of the path (no wildcards)."""
    q = db.query(AppLog)
    if level:
        q = q.filter(AppLog.level == level)
    if min_status:
        q = q.filter(AppLog.status >= min_status)
    if path:
        q = q.filter(func.substr(AppLog.path, 1, len(path)) == path)
    if user_id:
        q = q.filter(AppLog.user_id == user_id)
    if before_id:
        q = q.filter(AppLog.id < before_id)
    rows = q.order_by(AppLog.id.desc()).limit(limit).all()
    return [{"id": r.id, "ts": r.ts.isoformat(), "level": r.level, "request_id": r.request_id, "user_id": r.user_id,
             "method": r.method, "path": r.path, "status": r.status, "latency_ms": r.latency_ms, "message": r.message} for r in rows]


@router.get("/audit")
def audit_log(action: str | None = Query(None, pattern="^[a-z_]{1,40}$"), user_id: int | None = Query(None, ge=1),
              before_id: int | None = Query(None, ge=1), limit: int = Query(100, ge=1, le=200),
              admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Security activity of all accounts (sign-ins, failed sign-ins, imports, uploads, consent changes...)."""
    q = db.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action == action)
    if user_id:
        q = q.filter(AuditLog.user_id == user_id)
    if before_id:
        q = q.filter(AuditLog.id < before_id)
    rows = q.order_by(AuditLog.id.desc()).limit(limit).all()
    return [{"id": r.id, "ts": r.ts.isoformat(), "user_id": r.user_id, "action": r.action, "detail": r.detail} for r in rows]


@router.get("/ai/status")
def ai_status(admin: User = Depends(require_admin)):
    return {**llm.status(), "calls_today": llm.calls_today(), "daily_cap": get_settings().llm_daily_cap}


@router.post("/ai/ping")
def ai_ping(admin: User = Depends(require_admin)):
    user_quota(admin.id, "ping", per_min=3, per_day=30)
    return llm.ping()


@router.post("/ai/eval")
def ai_eval(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Golden-question quality check of the assistant, on the ADMIN'S OWN data (ground truth from analytics)."""
    user_quota(admin.id, "eval", per_min=1, per_day=get_settings().eval_per_day,
               message="The quality check can run a few times a day - try again later")
    return llm_eval.run_eval(db, admin)


@router.get("/ai/eval/latest")
def ai_eval_latest(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    last = db.query(LLMEvalResult).filter_by(user_id=admin.id).order_by(LLMEvalResult.id.desc()).first()
    if not last:
        return {"run_id": None, "results": []}
    rows = db.query(LLMEvalResult).filter_by(user_id=admin.id, run_id=last.run_id).all()
    return {"run_id": last.run_id, "provider": last.provider,
            "results": [{"qtype": r.qtype, "question": r.question, "expected": r.expected, "answer": r.answer, **r.metrics} for r in rows]}


@router.post("/learning/evaluate")
def learning_evaluate(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Built-in rules vs. personalised categoriser on the ADMIN'S OWN labelled spends (counts only, no names)."""
    user_quota(admin.id, "learning_eval", per_min=2, per_day=30)
    return pc.evaluate(db, admin)
