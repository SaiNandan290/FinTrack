import re
import datetime as dt
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

Priority = Literal["critical", "high", "medium", "low"]
Kind = Literal["expense", "income"]
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
MAX_AMOUNT = 100_000_000
DateT = dt.date


def check_month(v: str) -> str:
    if not MONTH_RE.match(v):
        raise ValueError("month must be YYYY-MM")
    return v


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---- auth
class Credentials(Strict):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class RefreshIn(Strict):
    refresh_token: str = Field(max_length=2000)


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    email_notifications: bool
    account_id: str
    ai_enabled: bool
    learn_categories: bool
    is_admin: bool = False


class UserPrefs(Strict):
    email_notifications: bool | None = None
    ai_enabled: bool | None = None
    learn_categories: bool | None = None


# ---- transactions
class TxIn(Strict):
    id: str | None = Field(default=None, min_length=36, max_length=36)  # client-generated UUID
    kind: Kind = "expense"
    amount: float = Field(gt=0, le=MAX_AMOUNT)
    category: str = Field(min_length=1, max_length=60)
    payment_method: str = Field(default="other", min_length=1, max_length=30)
    priority: Priority | None = None
    apply_priority_to_category: bool = False
    description: str | None = Field(default=None, max_length=200)
    date: DateT
    is_recurring: bool = False
    status: Literal["confirmed", "pending"] = "confirmed"

    @field_validator("category", "payment_method")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("must not be blank")
        return v


class TxPatch(Strict):
    kind: Kind | None = None
    amount: float | None = Field(default=None, gt=0, le=MAX_AMOUNT)
    category: str | None = Field(default=None, min_length=1, max_length=60)
    payment_method: str | None = Field(default=None, min_length=1, max_length=30)
    priority: Priority | None = None
    apply_priority_to_category: bool = False
    description: str | None = Field(default=None, max_length=200)
    date: DateT | None = None
    is_recurring: bool | None = None
    status: Literal["confirmed", "pending"] | None = None


class TxOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    kind: str
    amount: float
    category: str
    payment_method: str
    priority: str
    priority_overridden: bool
    description: str | None
    date: DateT
    is_recurring: bool
    status: str
    source: str
    deleted: bool
    updated_at: datetime
    review_reason: str | None = None
    category_source: str | None = None


class SyncOut(BaseModel):
    items: list[TxOut]
    cursor: str


class ConfirmIn(Strict):
    amount: float | None = Field(default=None, gt=0, le=MAX_AMOUNT)


# ---- plan
class IncomeIn(Strict):
    month: str
    amount: float = Field(ge=0, le=MAX_AMOUNT)

    @field_validator("month")
    @classmethod
    def _month(cls, v: str) -> str:
        return check_month(v)


class GoalIn(Strict):
    name: str = Field(min_length=1, max_length=100)
    target_amount: float = Field(gt=0, le=MAX_AMOUNT * 10)
    months: int = Field(ge=1, le=600)
    start_month: str
    saved_so_far: float = Field(default=0, ge=0)

    @field_validator("start_month")
    @classmethod
    def _month(cls, v: str) -> str:
        return check_month(v)


class GoalOut(GoalIn):
    model_config = ConfigDict(from_attributes=True, extra="ignore")
    id: int


class BudgetIn(Strict):
    category: str = Field(min_length=1, max_length=60)
    monthly_limit: float = Field(ge=0, le=MAX_AMOUNT)


class PriorityRuleIn(Strict):
    category: str = Field(min_length=1, max_length=60)
    priority: Priority


# ---- import
class ColumnMapping(Strict):
    date: str | None = None
    amount: str | None = None
    debit: str | None = None
    credit: str | None = None
    category: str | None = None
    payment_method: str | None = None
    description: str | None = None
    kind: str | None = None


class ImportCommit(Strict):
    mode: Literal["transactions", "budget"]
    mapping: ColumnMapping


# ---- UPI (already redacted on-device; extra fields are rejected on purpose)
ReviewReason = Literal["new_sender", "unclear_wording", "possible_duplicate", "possible_self_transfer"]
CreditHint = Literal["refund", "cashback", "salary", "interest"]


class UpiEvent(Strict):
    id: str = Field(min_length=36, max_length=36)
    amount: float = Field(gt=0, le=MAX_AMOUNT)
    timestamp: datetime
    merchant: str | None = Field(default=None, max_length=80)
    # How the money moved, detected on the phone from the message wording (a fixed code - never free text).
    mode: Literal["UPI", "NEFT", "IMPS", "RTGS", "NETBANKING", "CREDIT_CARD", "DEBIT_CARD", "AUTOPAY", "ATM", "OTHER"] = "UPI"
    channel: Literal["notification", "sms"] | None = None
    review: ReviewReason | None = None  # set by the phone when a capture should be checked before it counts
    # "credit" = money received (stored as income). Older app versions send no direction: those are spends.
    direction: Literal["debit", "credit"] = "debit"
    hint: CreditHint | None = None  # credits only: what kind of money in the bank message described

    @model_validator(mode="after")
    def _hint_only_for_credits(self):
        if self.hint is not None and self.direction != "credit":
            raise ValueError("hint is only allowed for money received")
        return self

    @field_validator("timestamp")
    @classmethod
    def _sane_time(cls, v: datetime) -> datetime:
        naive = v.replace(tzinfo=None)
        if naive.year < 2000 or naive > datetime.now() + dt.timedelta(days=2):
            raise ValueError("timestamp out of range")
        return v


class UpiBatch(Strict):
    events: list[UpiEvent] = Field(max_length=100)


class PhoneOrphanIn(Strict):
    """The account a phone records for, when the person believes it was deleted."""
    account_id: str = Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


class PhoneHandoverIn(Strict):
    """Email and password of the account a phone currently records payments for, plus that account's random id
    (as the phone knows it). Checked only; never stored, and no sign-in tokens are issued."""
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    account_id: str = Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


# ---- chat
class ChatTurn(Strict):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class ChatIn(Strict):
    message: str = Field(min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)
