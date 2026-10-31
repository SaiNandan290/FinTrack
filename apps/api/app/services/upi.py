"""Defence-in-depth redaction for UPI events.

The Android app parses and redacts notifications on-device. The server still scrubs the one
free-text field it receives (merchant) so a buggy or malicious client cannot persist VPAs,
phone numbers, account digits or reference IDs.
"""
import re

_PATTERNS = [
    re.compile(r"[\w.\-]+@[\w\-]+(\.[\w\-]+)*"),  # VPA / email
    re.compile(r"\+?\d[\d\s\-]{8,}\d"),  # phone-like / long digit groups
    re.compile(r"[xX*]{2,}\s?\d{2,}"),  # masked account numbers
    re.compile(r"\d{4,}"),  # reference ids, partial account numbers
    re.compile(r"\b(?:upi|ref|txn|utr|vpa|a/c|acct|account)\b[:.\s-]*", re.I),
]


def sanitize_merchant(text: str | None) -> str | None:
    if not text:
        return None
    s = text
    for p in _PATTERNS:
        s = p.sub(" ", s)
    s = re.sub(r"[^\w &'.\-]", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" .-")[:40]
    return s if re.search(r"[A-Za-z]{2,}", s) else None
