"""Evaluate the personalised categoriser on YOUR OWN labelled spends - locally, for the project report.

Reads your FinTrack database on this PC (the same one the API uses, via apps/api/.env), runs the prequential
evaluation from apps/api/app/services/personal_categorizer.py (each spend predicted only from choices made before
it, oldest first), and writes aggregate results to ml/reports/ (git-ignored). Nothing is sent anywhere and the
output contains no receiver names or notes - only counts, accuracies and your category names.

    python evaluate_personal.py --email you@example.com
"""
import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
API = ROOT.parent / "apps" / "api"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True, help="the FinTrack account to evaluate (on your local database)")
    a = ap.parse_args()
    os.chdir(API)  # relative DATABASE_URL (sqlite:///./fintrack.db) resolves exactly as it does for the API
    sys.path.insert(0, str(API))
    from app.db import SessionLocal  # noqa: E402
    from app.models import User  # noqa: E402
    from app.services import personal_categorizer as pc  # noqa: E402

    with SessionLocal() as db:
        user = db.query(User).filter_by(email=a.email.lower()).first()
        if not user:
            sys.exit("No account with that e-mail in the local database.")
        res = pc.evaluate(db, user)
    out = ROOT / "reports"
    out.mkdir(exist_ok=True)
    (out / "personal_categorizer.json").write_text(json.dumps(res, indent=2))
    print(f"labelled spends: {res['labels']}")
    print(f"built-in rules accuracy : {res['builtin_rules_accuracy']}")
    print(f"personalised accuracy   : {res['personalised_accuracy']}")
    print(f"  from memory / model   : {res['answered_from_memory']} / {res['answered_by_model']}")
    if res["note"]:
        print("note:", res["note"])
    if res["learning_curve"]:
        try:
            import matplotlib
            matplotlib.use("Agg")
            import matplotlib.pyplot as plt
            xs = [p["after_labels"] for p in res["learning_curve"]]
            ys = [p["accuracy_last_25"] * 100 for p in res["learning_curve"]]
            fig, ax = plt.subplots(figsize=(6, 3.2))
            ax.plot(xs, ys, marker="o")
            ax.axhline((res["builtin_rules_accuracy"] or 0) * 100, ls="--", color="grey", label="built-in rules (overall)")
            ax.set_xlabel("your labelled spends so far"); ax.set_ylabel("accuracy, last 25 (%)"); ax.set_ylim(0, 100)
            ax.legend(); ax.spines[["top", "right"]].set_visible(False)
            (out / "figures").mkdir(exist_ok=True)
            fig.savefig(out / "figures" / "personal_learning_curve.png", dpi=200, bbox_inches="tight")
        except ImportError:
            pass
    print(f"written: {out / 'personal_categorizer.json'}")


if __name__ == "__main__":
    main()
