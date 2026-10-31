from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import User
from ..services import analytics as an
from ..services.rollover import ensure_current

router = APIRouter(prefix="/analytics", tags=["analytics"])
MonthQ = Query(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")


@router.get("/summary")
def summary(month: str | None = MonthQ, user: User = Depends(current_user), db: Session = Depends(get_db)):
    month = month or an.current_month()
    if month == an.current_month():
        ensure_current(db, user.id)
    return an.summary(db, user, month)


@router.get("/trend")
def trend(months: int = Query(6, ge=2, le=24), user: User = Depends(current_user), db: Session = Depends(get_db)):
    return an.trend(db, user, months)


@router.get("/sankey")
def sankey(month: str | None = MonthQ, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return an.sankey(db, user, month or an.current_month())
