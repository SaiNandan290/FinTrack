"""Learns each user's own categories from the choices they make (an add-on in front of the built-in rules).

Order used to categorise a payment or an uncategorised spend:
  1. memory - the user's latest choice for the same receiver ("Netflix" -> Entertainment after one correction)
  2. model  - a small Naive Bayes text classifier over the user's labelled receivers/notes (guesses for receivers
              never seen before, once there is enough data and it is confident)
  3. built-in keyword rules / optional trained model (services.categorizer)
  4. Miscellaneous

Security and privacy by design:
  * Learns ONLY from categories the user chose (category_source "user") or imported from their own file ("import").
    Its own guesses ("learned") and automatic ones ("auto": captured UPI payments, keyword rules) are never used as
    training labels, so an injected/fake payment cannot teach it anything unless the user edits it.
  * Nothing new is stored: receiver names stay encrypted in transactions.description. The learner is rebuilt in
    memory from the user's own rows when needed and then discarded - no model files (no pickle), no cache shared
    between users, no receiver names in logs or evaluation output.
  * Bounded work: at most MAX_EXAMPLES most recent labelled rows per build.
  * Spends and income are learned separately: a friend you pay for dinner ("Food") and who pays you back for rent
    ("Rent share") never mix, and income categories are never suggested for spends.
"""
import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from ..models import Transaction, User
from .categorizer import categorize
from .priority import MISC, normalize_category

MAX_EXAMPLES = 3000
MIN_EXAMPLES_FOR_MODEL = 10
MIN_CONFIDENCE = 0.6
LABEL_SOURCES = ("user", "import")

_STOP = {"pvt", "private", "ltd", "limited", "llp", "inc", "india", "the", "upi", "payment", "paid", "to", "via",
         "and", "co", "company", "services", "service", "technologies", "tech", "online"}


def receiver_key(text: str | None) -> str:
    """'ZEPTO MARKETPLACE PVT LTD' -> 'zepto marketplace'. Empty string if nothing usable."""
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    words = [w for w in words if w not in _STOP and not w.isdigit()]
    return " ".join(words)[:80]


def _features(key: str) -> list[str]:
    out: list[str] = []
    for w in key.split():
        out.append("w:" + w)
        padded = f"<{w}>"
        out += ["c:" + padded[i:i + 3] for i in range(max(1, len(padded) - 2))]
    return out


class NaiveBayes:
    """Multinomial NB over word + character-trigram features. Tiny, deterministic, trained in memory."""

    def __init__(self, alpha: float = 0.5):
        self.alpha = alpha
        self.class_docs: Counter = Counter()
        self.class_feats: dict[str, Counter] = defaultdict(Counter)
        self.class_total: Counter = Counter()
        self.vocab: set[str] = set()
        self.n = 0

    def add(self, key: str, label: str) -> None:
        feats = _features(key)
        if not feats:
            return
        self.n += 1
        self.class_docs[label] += 1
        self.class_feats[label].update(feats)
        self.class_total[label] += len(feats)
        self.vocab.update(feats)

    def predict(self, key: str) -> tuple[str | None, float]:
        feats = _features(key)
        if not feats or self.n < MIN_EXAMPLES_FOR_MODEL or len(self.class_docs) < 2:
            return None, 0.0
        v = len(self.vocab) + 1
        scores = {}
        for c, docs in self.class_docs.items():
            s = math.log(docs / self.n)
            cf, tot = self.class_feats[c], self.class_total[c] + self.alpha * v
            for f in feats:
                s += math.log((cf.get(f, 0) + self.alpha) / tot)
            scores[c] = s
        best = max(scores, key=scores.get)
        # Evidence gate: only guess when this receiver really resembles ones the user labelled with that category
        # (a shared word, or at least half of its letter-trigrams). Otherwise priors alone would "guess" for a
        # completely unrelated name (e.g. Swiggy -> Entertainment), so the built-in rules decide instead.
        known = self.class_feats[best]
        words = [f for f in feats if f.startswith("w:")]
        grams = [f for f in feats if f.startswith("c:")]
        shared_word = any(known.get(w) for w in words)
        gram_overlap = sum(1 for g in grams if known.get(g)) / max(1, len(grams))
        if not shared_word and gram_overlap < 0.5:
            return None, 0.0
        m = scores[best]
        z = sum(math.exp(s - m) for s in scores.values())
        return best, 1.0 / z


@dataclass
class Learner:
    memory: dict[str, str] = field(default_factory=dict)
    model: NaiveBayes = field(default_factory=NaiveBayes)
    labels: int = 0

    def learn(self, text: str | None, category: str) -> None:
        key = receiver_key(text)
        if not key:
            return
        self.memory[key] = category  # latest choice wins
        self.model.add(key, category)
        self.labels += 1

    def suggest(self, text: str | None) -> tuple[str | None, str | None]:
        """(category, how) with how in {"memory", "model"}, or (None, None)."""
        key = receiver_key(text)
        if not key:
            return None, None
        if key in self.memory:
            return self.memory[key], "memory"
        cat, p = self.model.predict(key)
        if cat is not None and p >= MIN_CONFIDENCE:
            return cat, "model"
        return None, None


def _labelled(db: Session, user_id: int, kind: str = "expense") -> list[Transaction]:
    rows = (db.query(Transaction)
            .filter(Transaction.user_id == user_id, Transaction.deleted.is_(False), Transaction.kind == kind,
                    Transaction.category_source.in_(LABEL_SOURCES))
            .order_by(Transaction.updated_at.desc()).limit(MAX_EXAMPLES).all())
    return list(reversed(rows))  # oldest first, so later choices overwrite earlier ones in memory


def build(db: Session, user: User, kind: str = "expense") -> Learner:
    learner = Learner()
    if user.learn_categories is False:
        return learner
    for t in _labelled(db, user.id, kind):
        learner.learn(t.description, t.category)
    return learner


def categorize_for(learner: Learner | None, text: str | None) -> tuple[str, str]:
    """(category, category_source) for a spend the user did not categorise."""
    if learner is not None:
        cat, _how = learner.suggest(text)
        if cat:
            return cat, "learned"
    return (categorize(text) or MISC), "auto"


INCOME = "Income"
# Category for money received, from the type the phone recognised in the bank message (no text is sent).
INCOME_HINTS = {"refund": "Refund", "cashback": "Cashback", "salary": "Salary", "interest": "Interest"}


def categorize_income(learner: Learner | None, payer: str | None, hint: str | None = None) -> tuple[str, str]:
    """(category, category_source) for money received: your past choice for this payer / your learned income
    categories -> the type of credit (refund, salary...) -> "Income". Spend keyword rules are never used here,
    so a refund from Swiggy is not filed as "Food" income."""
    if learner is not None:
        cat, _how = learner.suggest(payer)
        if cat:
            return cat, "learned"
    return INCOME_HINTS.get(hint or "", INCOME), "auto"


def evaluate(db: Session, user: User) -> dict:
    """Prequential (time-ordered) evaluation on the user's own labels: each labelled spend is predicted using ONLY
    the labels made before it, then learned. Compares the built-in rules with the personalised pipeline.
    Output contains counts and category names only - never receiver names or notes."""
    rows = [t for t in _labelled(db, user.id) if receiver_key(t.description)]
    learner = Learner()
    n = base_ok = pers_ok = from_memory = from_model = 0
    curve, window = [], []
    per_cat: dict[str, Counter] = defaultdict(Counter)
    for t in rows:
        truth = normalize_category(t.category).lower()
        base = (categorize(t.description) or MISC).lower()
        cat, how = learner.suggest(t.description)
        pers = (cat or categorize(t.description) or MISC).lower()
        n += 1
        base_ok += base == truth
        pers_ok += pers == truth
        from_memory += how == "memory"
        from_model += how == "model"
        per_cat[t.category]["n"] += 1
        per_cat[t.category]["personal_correct"] += pers == truth
        per_cat[t.category]["builtin_correct"] += base == truth
        window.append(pers == truth)
        if n % 25 == 0:
            curve.append({"after_labels": n, "accuracy_last_25": round(sum(window[-25:]) / 25, 3)})
        learner.learn(t.description, t.category)
    rate = lambda k: round(k / n, 3) if n else None  # noqa: E731
    return {
        "labels": n,
        "method": "prequential: each spend predicted from earlier labels only, oldest first",
        "builtin_rules_accuracy": rate(base_ok),
        "personalised_accuracy": rate(pers_ok),
        "answered_from_memory": rate(from_memory),
        "answered_by_model": rate(from_model),
        "learning_curve": curve,
        "per_category": sorted(({"category": c, **dict(v)} for c, v in per_cat.items()), key=lambda r: -r["n"])[:20],
        "note": None if n >= 30 else "Fewer than 30 labelled spends - numbers will be unstable.",
    }
