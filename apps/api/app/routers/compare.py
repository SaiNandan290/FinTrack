"""Context for "Compare before you buy" (Share -> FinTrack on the phone, Compare page on the website).

Privacy by design: the item or restaurant the user is comparing NEVER reaches the server - the phone/browser builds
the search links itself. This endpoint only receives the kind of purchase (grocery or food) and answers from data the
server already holds for this user: the category budget and this month's spend per quick-commerce / food-delivery app,
worked out from captured and imported payments. Nothing is stored and no outside service is called.
"""
import re
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import Budget, User
from ..security import user_quota
from ..services import analytics as an

router = APIRouter(prefix="/compare", tags=["compare"])

# Category whose budget the purchase uses (the app's built-in category names).
CATEGORY = {"grocery": "Groceries", "food": "Food"}

# Payee names as they appear in UPI / bank alerts. Swiggy's payee is the same for food and Instamart, so Swiggy is
# reported under food as "Swiggy (food + Instamart)" and Instamart only appears when the payee says Instamart.
PLATFORMS: dict[str, list[tuple[str, re.Pattern]]] = {
    "grocery": [
        ("Blinkit", re.compile(r"\b(?:blinkit|grofers)\b", re.I)),
        ("Zepto", re.compile(r"\b(?:zepto\w*|kiranakart)\b", re.I)),
        ("Instamart", re.compile(r"\binstamart\b", re.I)),
        ("BigBasket", re.compile(r"\b(?:big\s?basket|bbnow|supermarket grocery)\b", re.I)),
        ("JioMart", re.compile(r"\bjio\s?mart\b", re.I)),
    ],
    "food": [
        ("Swiggy (food + Instamart)", re.compile(r"\b(?:swiggy|bundl)\b(?!.*\binstamart\b)", re.I)),
        ("Zomato", re.compile(r"\b(?:zomato|eternal\s+(?:ltd|limited))\b", re.I)),
        ("magicpin", re.compile(r"\bmagic\s?pin\b", re.I)),
        ("EatSure", re.compile(r"\beat\s?sure\b", re.I)),
    ],
}

TIPS = {
    "grocery": [
        "Small orders often add delivery or handling fees. Adding what you need this week to one order saves a second fee.",
        "Compare the price per kg / litre, not the pack price: a 1 L pack and 2 x 500 ml are often priced differently.",
    ],
    "food": [
        "Restaurants often price the same dish differently on each app, and fees (delivery, platform, packaging) can add "
        "Rs 40-80. Compare the final total on the checkout screen, not the menu price.",
        "If you pay for a membership such as Swiggy One or Zomato Gold, check whether this order gets free delivery "
        "before switching apps.",
    ],
}


@router.get("/context")
def context(kind: Literal["grocery", "food"] = Query(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    user_quota(user.id, "compare_context", per_min=30)
    month = an.current_month()
    expenses = [t for t in an.tx_in_month(db, user.id, month) if t.kind == "expense"]
    category = CATEGORY[kind]
    spent = round(sum(t.amount for t in expenses if t.category.lower() == category.lower()), 2)
    b = db.query(Budget).filter(Budget.user_id == user.id, func.lower(Budget.category) == category.lower()).first()
    limit = round(b.monthly_limit, 2) if b else None

    platforms = []
    for name, rx in PLATFORMS[kind]:
        hits = [t for t in expenses if t.description and rx.search(t.description)]
        if hits:
            total = round(sum(t.amount for t in hits), 2)
            platforms.append({"name": name, "total": total, "orders": len(hits), "average": round(total / len(hits), 2)})
    platforms.sort(key=lambda p: -p["total"])
    return {
        "month": month,
        "kind": kind,
        "category": category,
        "budget": {"limit": limit, "spent": spent, "left": None if limit is None else round(limit - spent, 2)},
        "platforms": platforms,
        "platform_total": round(sum(p["total"] for p in platforms), 2),
        "platform_orders": sum(p["orders"] for p in platforms),
        "tips": TIPS[kind],
    }
