"""Merchant/description -> category. Keyword rules first, optional trained model (see /ml) as fallback."""
import logging
import re
from functools import lru_cache
from pathlib import Path

from ..config import get_settings

log = logging.getLogger("fintrack.categorizer")

MERCHANT_RULES: list[tuple[str, list[str]]] = [
    ("Groceries", ["bigbasket", "blinkit", "zepto", "dmart", "d-mart", "grocer", "supermarket", "reliance fresh", "instamart", "kirana", "kiranakart", "jiomart", "bbnow", "vegetable", "milk"]),
    ("Food", ["swiggy", "zomato", "restaurant", "cafe", "dominos", "mcdonald", "kfc", "pizza", "burger", "biryani", "starbucks", "bakery", "hotel", "dhaba", "chai", "eatery", "bundl", "magicpin", "eatsure"]),
    ("Transport", ["uber", "ola", "rapido", "irctc", "redbus", "metro", "petrol", "fuel", "hpcl", "bpcl", "iocl", "indian oil", "shell", "fastag", "parking", "auto", "cab", "railway", "bus"]),
    ("Shopping", ["amazon", "flipkart", "myntra", "ajio", "meesho", "nykaa", "decathlon", "ikea", "mall", "store"]),
    ("Subscriptions", ["netflix", "spotify", "hotstar", "prime video", "youtube", "apple", "google play", "zee5", "sonyliv", "subscription"]),
    ("Entertainment", ["bookmyshow", "pvr", "inox", "cinema", "movie", "game", "steam"]),
    ("Bills & Utilities", ["airtel", "jio", "bsnl", "vodafone", "vi prepaid", "broadband", "act fiber", "recharge", "electricity", "bescom", "tneb", "tangedco", "msedcl", "water board", "gas", "indane", "bharatgas", "dth", "tata play"]),
    ("Medical", ["pharmacy", "apollo", "medplus", "netmeds", "pharmeasy", "1mg", "hospital", "clinic", "diagnostic", "lab", "doctor", "dental"]),
    ("Rent", ["rent", "landlord", "nobroker"]),
    ("Education", ["school", "college", "university", "udemy", "coursera", "byju", "unacademy", "tuition", "exam"]),
    ("Insurance", ["lic", "insurance", "policybazaar", "hdfc life", "icici pru", "star health"]),
    ("Investments", ["zerodha", "groww", "upstox", "mutual fund", "sip", "kuvera", "ppf", "nps"]),
]


@lru_cache
def _model():
    path = Path(get_settings().categorizer_model_path)
    if not path.exists():
        return None
    try:
        import joblib  # optional dependency (ml/requirements.txt)

        return joblib.load(path)
    except Exception as e:  # pragma: no cover
        log.warning("could not load categorizer model: %s", e)
        return None


def categorize(text: str | None) -> str | None:
    if not text:
        return None
    t = text.lower()
    for cat, kws in MERCHANT_RULES:
        for kw in kws:
            if re.search(rf"(?<![a-z]){re.escape(kw)}(?![a-z])", t):
                return cat
    m = _model()
    if m is not None:
        try:
            return str(m.predict([t])[0])
        except Exception:  # pragma: no cover
            return None
    return None
