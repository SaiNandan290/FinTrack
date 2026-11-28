"""Spend priority engine.

Resolution order (first match wins):
  1. per-transaction override chosen by the user
  2. per-category rule saved by the user
  3. built-in keyword rules (with typo-tolerant fuzzy matching)
  4. default: medium
"""
import difflib
import re
import string

from sqlalchemy.orm import Session

from ..models import CategoryPriority

PRIORITIES = ("critical", "high", "medium", "low")

KEYWORDS: dict[str, list[str]] = {
    "critical": [
        "rent", "house rent", "mortgage", "emi", "loan", "grocer", "groceries", "utilities", "utility",
        "electricity", "water", "bill", "bills", "insurance", "medical", "health", "healthcare", "medicine",
        "pharmacy", "hospital", "doctor", "education", "tuition", "school", "fees", "childcare", "tax", "taxes",
        "gas", "lpg", "maintenance fee", "society",
    ],
    "high": [
        "transport", "transportation", "commute", "fuel", "petrol", "diesel", "mobile", "phone", "recharge",
        "internet", "broadband", "household", "home", "repair", "repairs", "investment", "investments", "sip",
        "mutual fund", "fund", "savings", "provident", "ppf", "family", "maid", "parents", "debt", "credit card payment",
    ],
    "medium": [
        "food", "dining", "restaurant", "eating out", "cafe", "snacks", "shopping", "clothes", "clothing", "apparel",
        "personal care", "beauty", "grooming", "gift", "gifts", "travel", "festival", "festivals", "pet", "books",
        "money transfer", "transfer", "other", "misc", "miscellaneous", "uncategorized", "fitness", "gym",
    ],
    "low": [
        "entertainment", "movie", "movies", "cinema", "game", "games", "gaming", "subscription", "subscriptions",
        "streaming", "hobby", "hobbies", "luxury", "alcohol", "bar", "party", "nightlife", "vacation", "holiday",
        "gadgets", "electronics", "collectibles", "lottery", "betting",
    ],
}
# check low & critical before high/medium so e.g. "mobile games" is low and "health insurance" is critical
CHECK_ORDER = ("critical", "low", "high", "medium")
_ALL = {kw: p for p in PRIORITIES for kw in KEYWORDS[p]}


MISC = "Miscellaneous"
_MISC_ALIASES = {"", "uncategorized", "uncategorised", "other", "others", "misc", "miscellaneous", "unknown", "general"}


def normalize_category(raw: str) -> str:
    """Canonical category label. Blank / 'other' / 'uncategorized' all become the catch-all 'Miscellaneous'."""
    s = re.sub(r"\s+", " ", (raw or "").strip())[:60]
    if s.lower() in _MISC_ALIASES:
        return MISC
    return s if (s.isupper() and len(s) <= 4) else string.capwords(s)


def keyword_priority(category: str) -> str | None:
    text = re.sub(r"[^a-z0-9 ]+", " ", category.lower()).strip()
    tokens = text.split()
    for pri in CHECK_ORDER:
        for kw in KEYWORDS[pri]:
            if " " in kw:
                if kw in text:
                    return pri
            elif any(t == kw or (len(kw) >= 5 and t.startswith(kw)) for t in tokens):
                return pri
    for t in tokens:  # typo tolerance: "grocerys", "entertainmnt"
        m = difflib.get_close_matches(t, _ALL.keys(), n=1, cutoff=0.84)
        if m:
            return _ALL[m[0]]
    return None


def default_priority(category: str) -> str:
    return keyword_priority(category) or "medium"


def user_rules(db: Session, user_id: int) -> dict[str, str]:
    rows = db.query(CategoryPriority).filter_by(user_id=user_id).all()
    return {r.category.lower(): r.priority for r in rows}


def resolve_priority(category: str, rules: dict[str, str]) -> str:
    return rules.get(category.lower()) or default_priority(category)
