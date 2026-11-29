from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import ChatLog, LLMEvalResult, User
from ..schemas import ChatIn
from ..services import chat as chat_svc
from ..config import get_settings
from ..security import user_quota
from ..services import llm, llm_eval

router = APIRouter(prefix="/chat", tags=["chat"])


@router.get("/status")
def status(user: User = Depends(current_user)):
    return {**llm.status(), "user_enabled": user.ai_enabled}


@router.post("/ping")
def ping(user: User = Depends(current_user)):
    user_quota(user.id, "ping", per_min=3, per_day=30)
    return llm.ping()


@router.post("")
def ask(body: ChatIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = get_settings()
    user_quota(user.id, "chat", per_min=s.chat_per_min, per_day=s.chat_per_day)
    return chat_svc.answer(db, user, body.message, [h.model_dump() for h in body.history])


@router.get("/history")
def history(limit: int = Query(30, ge=1, le=100), user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(ChatLog).filter_by(user_id=user.id).order_by(ChatLog.id.desc()).limit(limit).all()
    return [{"question": r.question, "answer": r.answer, "sources": r.sources, "provider": r.provider,
             "ts": r.ts.isoformat()} for r in reversed(rows)]


@router.post("/eval")
def run_eval(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Runs the golden-question evaluation against YOUR data (ground truth from SQL/analytics, not the LLM)."""
    user_quota(user.id, "eval", per_min=1, per_day=get_settings().eval_per_day,
               message="The quality check can run a few times a day - try again later")
    return llm_eval.run_eval(db, user)


@router.get("/eval/latest")
def latest_eval(user: User = Depends(current_user), db: Session = Depends(get_db)):
    last = db.query(LLMEvalResult).filter_by(user_id=user.id).order_by(LLMEvalResult.id.desc()).first()
    if not last:
        return {"run_id": None, "results": []}
    rows = db.query(LLMEvalResult).filter_by(user_id=user.id, run_id=last.run_id).all()
    return {"run_id": last.run_id, "provider": last.provider,
            "results": [{"qtype": r.qtype, "question": r.question, "expected": r.expected, "answer": r.answer, **r.metrics} for r in rows]}
