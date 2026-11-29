from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import ChatLog, User
from ..schemas import ChatIn
from ..services import chat as chat_svc
from ..config import get_settings
from ..security import user_quota
from ..services import llm

router = APIRouter(prefix="/chat", tags=["chat"])


@router.get("/status")
def status(user: User = Depends(current_user)):
    """What a user needs for the consent prompt. Model names, key details and the connection test are admin-only."""
    st = llm.status()
    return {"configured": st["configured"], "provider": st["provider"], "user_enabled": user.ai_enabled}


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
