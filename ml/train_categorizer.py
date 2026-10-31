"""Transaction categoriser: free-text note (merchant/description) -> category.

Features are the NOTE only (what is available for a UPI payment), never the subcategory (that would leak the label).
Compares LinearSVC / LogisticRegression / ComplementNB with 5-fold stratified CV (macro-F1),
reports a held-out test set, saves the best model to artifacts/categorizer.joblib (loaded by the API if present).
"""
import argparse
import json

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.calibration import CalibratedClassifierCV  # noqa: F401  (kept for easy swap to probabilities)
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import ConfusionMatrixDisplay, classification_report, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

from common import ARTIFACTS, REPORTS, clean, load_raw


def features():
    return FeatureUnion([
        ("word", TfidfVectorizer(ngram_range=(1, 2), min_df=1, sublinear_tf=True)),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=2, sublinear_tf=True)),
    ])


def main(path: str, min_class: int, seed: int):
    df, _ = clean(load_raw(path))
    df = df[(df["kind"] == "expense") & (df["note_clean"].str.len() > 2)]
    counts = df["category"].value_counts()
    df["label"] = df["category"].where(df["category"].map(counts) >= min_class, "Other")
    X, y = df["note_clean"].values, df["label"].values
    print(f"{len(df)} labelled rows, {df['label'].nunique()} classes")

    models = {
        "linear_svc": LinearSVC(C=1.0, class_weight="balanced"),
        "logreg": LogisticRegression(max_iter=2000, C=5.0, class_weight="balanced"),
        "complement_nb": ComplementNB(alpha=0.3),
    }
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, stratify=y, random_state=seed)
    cv = StratifiedKFold(5, shuffle=True, random_state=seed)
    results, fitted = {}, {}
    for name, clf in models.items():
        pipe = Pipeline([("feats", features()), ("clf", clf)])
        scores = cross_val_score(pipe, Xtr, ytr, cv=cv, scoring="f1_macro")
        pipe.fit(Xtr, ytr)
        pred = pipe.predict(Xte)
        results[name] = {"cv_macro_f1_mean": round(float(scores.mean()), 4), "cv_macro_f1_std": round(float(scores.std()), 4),
                         "test_macro_f1": round(float(f1_score(yte, pred, average="macro")), 4),
                         "test_accuracy": round(float((pred == yte).mean()), 4)}
        fitted[name] = (pipe, pred)
        print(name, results[name])

    # majority-class baseline for context
    base = float((yte == counts.index[0]).mean())
    best = max(results, key=lambda k: results[k]["cv_macro_f1_mean"])
    pipe, pred = fitted[best]
    rep = classification_report(yte, pred, output_dict=True, zero_division=0)
    ConfusionMatrixDisplay.from_predictions(yte, pred, xticks_rotation=60, colorbar=False, cmap="Purples")
    plt.gcf().set_size_inches(8, 7); plt.tight_layout()
    plt.savefig(REPORTS / "figures" / "categorizer_confusion.png", dpi=130); plt.close()

    final = Pipeline([("feats", features()), ("clf", models[best].__class__(**models[best].get_params()))]).fit(X, y)
    joblib.dump(final, ARTIFACTS / "categorizer.joblib")
    out = {"n_rows": int(len(df)), "n_classes": int(df["label"].nunique()), "majority_baseline_accuracy": round(base, 4),
           "models": results, "best_model": best, "per_class_test": {k: {m: round(v[m], 3) for m in ("precision", "recall", "f1-score", "support")}
                                                                         for k, v in rep.items() if isinstance(v, dict)}}
    (REPORTS / "categorizer_metrics.json").write_text(json.dumps(out, indent=2))
    print(f"best={best}; saved artifacts/categorizer.joblib and reports/categorizer_metrics.json")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True); ap.add_argument("--min-class", type=int, default=25); ap.add_argument("--seed", type=int, default=42)
    a = ap.parse_args(); main(a.data, a.min_class, a.seed)
