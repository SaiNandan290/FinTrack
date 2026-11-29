"""Load a CSV/XLSX (e.g. the Kaggle Daily Household Transactions file) into a demo account using the same importer the app uses.

  python -m app.scripts.seed --file "../../ml/data/Daily Household Transactions.csv" --email demo@fintrack.app --password demo-pass-123
"""
import argparse
import sys

from .. import migrate
from ..config import get_settings
from ..db import Base, SessionLocal, engine
from ..models import Transaction, User
from ..security import hash_password
from ..services import importer as imp
from ..services.categorizer import categorize
from ..services.priority import MISC, normalize_category, resolve_priority, user_rules


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--email", default="demo@fintrack.app")
    ap.add_argument("--password", default="demo-pass-123")
    ap.add_argument("--allow-prod", action="store_true", help="really seed a production database (not recommended)")
    a = ap.parse_args()
    if get_settings().is_prod and not a.allow_prod:
        sys.exit("Refusing to create a demo account with a known password on a production database (ENV=prod).")
    Base.metadata.create_all(engine)
    migrate.run(engine)
    with open(a.file, "rb") as f:
        df = imp.read_table(f.read(), a.file)
    mapping = imp.detect_mapping(df)
    recs, errors = imp.to_records(df, mapping)
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=a.email).first() or User(email=a.email, password_hash=hash_password(a.password))
        db.add(user)
        db.commit()
        rules = user_rules(db, user.id)
        for r in recs:
            cat = normalize_category(r["category"] or categorize(r["description"]) or MISC)
            db.add(Transaction(user_id=user.id, kind=r["kind"], amount=r["amount"], category=cat, payment_method=r["payment_method"],
                               priority=resolve_priority(cat, rules), description=r["description"], date=r["date"], source="import",
                               category_source="import" if r["category"] else "auto"))
        db.commit()
    print(f"mapping={mapping}\nimported={len(recs)} skipped={len(errors)}  login: {a.email} / {a.password}")


if __name__ == "__main__":
    main()
