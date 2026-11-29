"""Monthly cycle automation: carry recurring critical payments into the next month as 'pending'."""
import calendar
import logging
import uuid
from datetime import date, timedelta

from sqlalchemy.orm import Session

from ..db import SessionLocal
from ..config import get_settings
from ..models import AppLog, AuditLog, Transaction, User, utcnow
from . import analytics as an
from .mailer import send_mail

log = logging.getLogger("fintrack.rollover")


def _key(t: Transaction) -> tuple:
    return (t.category.lower(), t.payment_method.lower(), (t.description or "").lower())


def rollover(db: Session, user_id: int, target_month: str) -> list[Transaction]:
    """Idempotent: copies last month's recurring critical expenses into target_month (status=pending)."""
    prev = an.shift_month(target_month, -1)
    source = [
        t for t in an.tx_in_month(db, user_id, prev, pending=None)
        if t.kind == "expense" and t.is_recurring and t.priority == "critical"
    ]
    existing = {_key(t) for t in an.tx_in_month(db, user_id, target_month, pending=None) if t.kind == "expense"}
    lo, hi = an.month_range(target_month)
    created = []
    for t in source:
        if _key(t) in existing:
            continue
        existing.add(_key(t))
        day = min(t.date.day, calendar.monthrange(lo.year, lo.month)[1])
        n = Transaction(
            id=str(uuid.uuid4()), user_id=user_id, kind="expense", amount=t.amount, category=t.category,
            payment_method=t.payment_method, priority="critical", priority_overridden=t.priority_overridden,
            description=t.description, date=date(lo.year, lo.month, day), is_recurring=True,
            status="pending", source="rollover",
        )
        db.add(n)
        created.append(n)
    if created:
        db.add(AuditLog(user_id=user_id, action="rollover", detail=f"{target_month}: {len(created)} recurring items"))
    db.commit()
    return created


def ensure_current(db: Session, user_id: int) -> None:
    """Lazy trigger so the cycle works even when the scheduler is asleep (free-tier hosting)."""
    rollover(db, user_id, an.current_month())


def monthly_job() -> None:
    """Run by APScheduler on the 1st: rollover + email each opted-in user."""
    month = an.current_month()
    with SessionLocal() as db:
        for user in db.query(User).all():
            try:
                created = rollover(db, user.id, month)
                if user.email_notifications:
                    lines = [f"- {t.category}: {t.amount:,.2f} (due {t.date})" for t in created] or ["- nothing new to carry over"]
                    body = (
                        f"Your {month} budget cycle has started.\n\nRecurring critical payments added (please confirm or "
                        f"update the amounts in the app):\n" + "\n".join(lines)
                    )
                    send_mail(user.email, f"FinTrack: {month} budget is ready", body)
            except Exception:
                log.exception("rollover failed for user %s", user.id)
                db.rollback()


def prune_logs() -> int:
    """Daily: request logs older than APP_LOG_RETENTION_DAYS are deleted (keeps a free database from filling up)."""
    cutoff = utcnow() - timedelta(days=get_settings().app_log_retention_days)
    with SessionLocal() as db:
        n = db.query(AppLog).filter(AppLog.ts < cutoff).delete(synchronize_session=False)
        db.commit()
    return n
