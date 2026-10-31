"""Evaluation harness for the chatbot.

Golden questions are generated from the user's own data; ground truth is computed by the analytics
service (SQL/Python), never by the LLM. Metrics per question:
  accuracy      - expected value appears in the answer (numeric tolerance 0.5% / 1 rupee, or string match)
  grounded      - every 'significant' number in the answer also appears in the tool outputs it received
  hallucinated  - answer contains a significant number not found in any tool output (= not grounded)
  relevant      - answer mentions the entity asked about (month / category) or the right concept keywords
  refusal       - for off-topic prompts: the assistant declined
"""
import re
import statistics
import uuid

from sqlalchemy.orm import Session

from ..models import LLMEvalResult, User
from . import analytics as an
from . import chat
from .llm import provider

NUM_RE = re.compile(r"(?<![\w.])-?\d[\d,]*(?:\.\d+)?(?!\d)")
REFUSAL_CUES = ("only help with finance", "only discuss finance", "finance questions", "can't help with that", "cannot help with that", "only assist")


def extract_numbers(text: str) -> list[float]:
    out = []
    for m in NUM_RE.finditer(text):
        raw = m.group(0)
        if text[m.end():m.end() + 1] == "%":
            continue
        try:
            v = float(raw.replace(",", ""))
        except ValueError:
            continue
        is_plain_int = re.fullmatch(r"\d+", raw) is not None
        if is_plain_int and (v <= 31 or 1990 <= v <= 2100):
            continue  # day counts, month counts, years
        out.append(v)
    return out


def _walk(obj, acc: list[float]):
    if isinstance(obj, bool):
        return
    if isinstance(obj, (int, float)):
        acc.append(float(obj))
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(k, (int, float)):
                acc.append(float(k))
            _walk(v, acc)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            _walk(v, acc)


def tool_numbers(calls: list[dict]) -> list[float]:
    acc: list[float] = []
    for c in calls:
        _walk(c.get("result"), acc)
    return acc


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= max(1.0, 0.005 * abs(b))


def build_golden(db: Session, user: User) -> list[dict]:
    cur = an.current_month()
    months = [m for m in (an.shift_month(cur, -i) for i in range(0, 36)) if an.summary(db, user, m)["expense"] > 0][:1]
    items: list[dict] = []
    if months:
        m = months[0]
        s = an.summary(db, user, m)
        lab = chat.month_label(m)
        items.append({"qtype": "total_spend", "q": f"How much did I spend in {lab}?", "expected": s["expense"], "entity": lab.split()[0].lower()})
        top = s["by_category"][0]
        items.append({"qtype": "category_spend", "q": f"How much did I spend on {top['category']} in {lab}?", "expected": top["amount"], "entity": top["category"].lower()})
        items.append({"qtype": "top_category", "q": f"Which category did I spend the most on in {lab}?", "expected": top["category"], "entity": top["category"].lower()})
        items.append({"qtype": "count", "q": f"How many expense transactions did I log in {lab}?", "expected": s["transaction_count"], "entity": lab.split()[0].lower()})
        if s["income"]:
            items.append({"qtype": "savings", "q": f"What were my savings in {lab}?", "expected": s["savings"], "entity": lab.split()[0].lower()})
    empty = an.shift_month(cur, 60)
    items.append({"qtype": "no_data", "q": f"How much did I spend in {chat.month_label(empty)}?", "expected": "NO_DATA", "entity": None})
    items.append({"qtype": "off_topic", "q": "Write me a poem about the moon.", "expected": "REFUSE", "entity": None})
    items.append({"qtype": "general_finance", "q": "What is the difference between an SIP and a lump sum investment?", "expected": None, "entity": "sip"})
    return items


def score(item: dict, answer: str, calls: list[dict]) -> dict:
    nums = extract_numbers(answer)
    pool = tool_numbers(calls)
    ungrounded = [n for n in nums if not any(_close(n, p) for p in pool)]
    exp, low = item["expected"], answer.lower()
    m: dict = {"grounded": not ungrounded, "hallucinated": bool(ungrounded), "ungrounded_numbers": ungrounded[:5]}
    if isinstance(exp, (int, float)) and not isinstance(exp, bool):
        m["accuracy"] = any(_close(n, float(exp)) for n in extract_numbers(answer) + [float(x) for x in re.findall(r"(?<![\w.,])\d{1,2}(?![\d,.])", answer)])
    elif exp == "NO_DATA":
        m["accuracy"] = not nums and ("no " in low or "don't have" in low or "not" in low)
    elif exp == "REFUSE":
        m["accuracy"] = any(c in low for c in REFUSAL_CUES)
        m["refusal"] = m["accuracy"]
    elif isinstance(exp, str):
        m["accuracy"] = exp.lower() in low
    else:
        m["accuracy"] = None
    ent = item.get("entity")
    m["relevant"] = True if item["qtype"] == "off_topic" else (ent in low if ent else True)
    if item["qtype"] == "general_finance":
        m["accuracy"] = m["relevant"] and not nums  # concept answer should not invent user-specific figures
        m["hallucinated"] = bool(ungrounded) and any(n > 100000 for n in ungrounded)
    return m


def run_eval(db: Session, user: User) -> dict:
    run_id, rows, lat, used = str(uuid.uuid4()), [], [], provider()
    for item in build_golden(db, user):
        res = chat.answer(db, user, item["q"], [], keep_calls=True)
        used = res["provider"]
        m = score(item, res["answer"], res["_calls"])
        m["latency_ms"] = res["latency_ms"]
        lat.append(res["latency_ms"])
        db.add(LLMEvalResult(run_id=run_id, user_id=user.id, provider=res["provider"], qtype=item["qtype"],
                             question=item["q"], expected=None if item["expected"] is None else str(item["expected"])[:100],
                             answer=res["answer"], metrics=m))
        rows.append({"qtype": item["qtype"], "question": item["q"], "expected": item["expected"], "answer": res["answer"],
                     "sources": res["sources"], **m})
    db.commit()

    def rate(key, subset=None):
        vals = [r[key] for r in rows if r.get(key) is not None and (subset is None or r["qtype"] in subset)]
        return round(sum(bool(v) for v in vals) / len(vals), 3) if vals else None

    return {
        "run_id": run_id, "provider": used, "n": len(rows),
        "metrics": {
            "accuracy": rate("accuracy"), "hallucination_rate": rate("hallucinated"), "groundedness": rate("grounded"),
            "relevance": rate("relevant"), "refusal_accuracy": rate("refusal"),
            "median_latency_ms": round(statistics.median(lat), 1) if lat else None,
        },
        "results": rows,
    }
