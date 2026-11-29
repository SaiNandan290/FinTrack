import secrets
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .crypto import EncryptedStr
from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def new_token_key() -> str:
    return secrets.token_hex(16)


class User(Base):
    __tablename__ = "users"
    # AUTOINCREMENT: SQLite never hands a deleted user's id to a new account (defence in depth; tokens are also
    # bound to token_key below, so an old token can never authenticate as somebody else).
    __table_args__ = {"sqlite_autoincrement": True}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    email_notifications: Mapped[bool] = mapped_column(Boolean, default=False)  # opt-in (emails are not verified)
    # Random per-user value embedded in every token. Changing it signs the user out everywhere.
    token_key: Mapped[str] = mapped_column(String(32), default=new_token_key)
    # Stable random id that never changes or gets reused; the phone links its capture queue to it.
    account_id: Mapped[str] = mapped_column(String(36), default=lambda: str(uuid.uuid4()), unique=True)
    # The user agreed that questions and the data needed to answer them may be sent to the AI provider.
    ai_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    # Learn categories from this user's own choices (processed on the server only, never sent anywhere).
    learn_categories: Mapped[bool] = mapped_column(Boolean, default=True)
    # Admins see system logs and testing tools. Never settable through the API: granted with the server-side
    # command (python -m app.scripts.make_admin) or the one-time ADMIN_BOOTSTRAP_TOKEN claim.
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)


class Transaction(Base):
    __tablename__ = "transactions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10), default="expense")  # expense | income
    amount: Mapped[float] = mapped_column(Float)
    category: Mapped[str] = mapped_column(String(60))
    payment_method: Mapped[str] = mapped_column(String(30), default="other")
    priority: Mapped[str] = mapped_column(String(10), default="medium")  # critical|high|medium|low
    priority_overridden: Mapped[bool] = mapped_column(Boolean, default=False)
    description: Mapped[str | None] = mapped_column(EncryptedStr(600), nullable=True)
    date: Mapped[date] = mapped_column(Date, index=True)
    is_recurring: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(10), default="confirmed")  # confirmed | pending
    source: Mapped[str] = mapped_column(String(10), default="manual")  # manual|import|upi|rollover
    review_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)  # why a captured payment needs a look
    # Who chose the category: "user" (picked/edited by the user), "import" (from the user's own file),
    # "learned" (suggested from the user's past choices), "auto" (keyword rules / capture), None (rollover, legacy).
    # Only "user" and "import" are used to learn from (services/personal_categorizer.py).
    category_source: Mapped[str | None] = mapped_column(String(10), nullable=True)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, index=True)
    __table_args__ = (Index("ix_tx_user_date", "user_id", "date"),)


class CategoryPriority(Base):
    """User-level override: every spend in this category gets this priority."""

    __tablename__ = "category_priorities"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(60))
    priority: Mapped[str] = mapped_column(String(10))
    __table_args__ = (UniqueConstraint("user_id", "category", name="uq_user_category"),)


class Income(Base):
    __tablename__ = "incomes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    month: Mapped[str] = mapped_column(String(7))  # YYYY-MM
    amount: Mapped[float] = mapped_column(Float)
    __table_args__ = (UniqueConstraint("user_id", "month", name="uq_user_month"),)


class Goal(Base):
    __tablename__ = "goals"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    target_amount: Mapped[float] = mapped_column(Float)
    months: Mapped[int] = mapped_column(Integer)
    start_month: Mapped[str] = mapped_column(String(7))
    saved_so_far: Mapped[float] = mapped_column(Float, default=0.0)


class Budget(Base):
    """Per-category monthly limit (from an imported budget file or set manually)."""

    __tablename__ = "budgets"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(60))
    monthly_limit: Mapped[float] = mapped_column(Float)
    __table_args__ = (UniqueConstraint("user_id", "category", name="uq_budget_user_category"),)


class AppLog(Base):
    __tablename__ = "app_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    level: Mapped[str] = mapped_column(String(10))
    request_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    user_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    method: Mapped[str | None] = mapped_column(String(8), nullable=True)
    path: Mapped[str | None] = mapped_column(String(200), nullable=True)
    status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latency_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    message: Mapped[str | None] = mapped_column(String(500), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    user_id: Mapped[int | None] = mapped_column(Integer, index=True, nullable=True)
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[str | None] = mapped_column(String(300), nullable=True)


class ChatLog(Base):
    __tablename__ = "chat_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    question: Mapped[str] = mapped_column(EncryptedStr(2000))
    answer: Mapped[str] = mapped_column(EncryptedStr(6000))
    provider: Mapped[str] = mapped_column(String(20))
    latency_ms: Mapped[float] = mapped_column(Float)
    sources: Mapped[list | None] = mapped_column(JSON, nullable=True)


class LLMEvalResult(Base):
    __tablename__ = "llm_eval_results"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[str] = mapped_column(String(36), index=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(20))
    qtype: Mapped[str] = mapped_column(String(30))
    question: Mapped[str] = mapped_column(String(300))
    expected: Mapped[str | None] = mapped_column(String(100), nullable=True)
    answer: Mapped[str] = mapped_column(EncryptedStr(6000))
    metrics: Mapped[dict] = mapped_column(JSON)
